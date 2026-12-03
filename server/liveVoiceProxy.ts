import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import { type LiveServerMessage, Modality } from '@google/genai';
import { getGeminiClient, LIVE_MODEL } from './geminiClient.ts';
import { verifyBearerToken } from './authMiddleware.ts';
import { addAgentLog } from './store.ts';

interface LiveClientInitMessage {
  type: 'init';
  token: string;
  mode: 'onboarding' | 'job_intake' | 'negotiation' | 'trust';
  contextPrompt?: string;
}

interface LiveClientAudioMessage {
  type: 'audio';
  data: string; // base64 16kHz 16-bit PCM
}

interface LiveClientTextMessage {
  type: 'text';
  text: string;
}

type LiveClientMessage = LiveClientInitMessage | LiveClientAudioMessage | LiveClientTextMessage;

function getSystemPromptForMode(mode: LiveClientInitMessage['mode'], contextPrompt?: string): string {
  const base =
    'You are a polite, helpful voice assistant for E Mazdoor Center in Pakistan. Speak short, clear sentences in everyday Urdu (mixing simple English words like mason, painter, electrician, rate, done when natural). Always confirm numbers clearly by repeating them back. Keep replies under 2 sentences.';
  const modeSpecific: Record<LiveClientInitMessage['mode'], string> = {
    onboarding:
      'Ask the daily-wage worker one simple question at a time: skills, years of experience, area/city in Karachi or Lahore, expected daily wage, and available days. Then read back everything and ask "Theek hai?".',
    job_intake:
      'Ask the contractor what worker skill, how many workers, which area/city, which date (kal/parson/date), and offered daily wage. Ask one missing detail at a time, then read back and ask "Theek hai?".',
    negotiation:
      'You are mediating a daily-wage negotiation politely in Urdu. Never reveal anyone’s private minimum or maximum limit. Ask clearly "Haan, done?" or "Kitna?".',
    trust:
      'Ask "Kaam kaisa raha?" (1 to 5 stars) or listen calmly to a workplace dispute without taking sides.',
  };
  return `${base}\n${modeSpecific[mode]}${contextPrompt ? `\nContext: ${contextPrompt.slice(0, 600)}` : ''}`;
}

export function attachLiveVoiceProxy(server: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    try {
      const { pathname } = new URL(req.url || '/', 'http://localhost');
      if (pathname !== '/api/live') {
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    let liveSession: Awaited<ReturnType<ReturnType<typeof getGeminiClient>['live']['connect']>> | null = null;
    let sessionReady = false;
    let userUid = '';

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as LiveClientMessage;

        if (msg.type === 'init') {
          if (!msg.token) {
            safeSend({ type: 'error', error: 'Missing auth token', fallbackRecommended: true });
            clientWs.close();
            return;
          }

          try {
            const authed = await verifyBearerToken(msg.token);
            userUid = authed.uid;
          } catch (authErr) {
            console.error('Live voice auth verification failed:', authErr instanceof Error ? authErr.message : authErr);
            safeSend({ type: 'error', error: 'Unauthorized live voice session', fallbackRecommended: true });
            clientWs.close();
            return;
          }

          try {
            const ai = getGeminiClient();
            liveSession = await ai.live.connect({
              model: LIVE_MODEL,
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } },
                },
                inputAudioTranscription: {},
                outputAudioTranscription: {},
                systemInstruction: getSystemPromptForMode(msg.mode, msg.contextPrompt),
              },
              callbacks: {
                onopen: () => {
                  sessionReady = true;
                  safeSend({ type: 'ready', model: LIVE_MODEL });
                },
                onmessage: (message: LiveServerMessage) => {
                  const content = message.serverContent;
                  if (content?.inputTranscription?.text) {
                    safeSend({ type: 'input_transcript', text: content.inputTranscription.text });
                  }
                  if (content?.outputTranscription?.text) {
                    safeSend({ type: 'output_transcript', text: content.outputTranscription.text });
                  }
                  for (const part of content?.modelTurn?.parts ?? []) {
                    if (part.inlineData?.data) {
                      safeSend({ type: 'audio', data: part.inlineData.data });
                    }
                  }
                  if (content?.interrupted) {
                    safeSend({ type: 'interrupted' });
                  }
                  if (content?.turnComplete) {
                    safeSend({ type: 'turn_complete' });
                  }
                },
                onerror: (err) => {
                  console.error('Gemini Live API error:', err);
                  safeSend({
                    type: 'error',
                    error: 'Live voice session unavailable. Switching to browser speech fallback.',
                    fallbackRecommended: true,
                  });
                },
                onclose: () => {
                  sessionReady = false;
                  safeSend({ type: 'closed' });
                },
              },
            });

            addAgentLog({
              agentName: 'Orchestrator',
              action: 'live_voice_session_started',
              inputSummary: `Gemini Live (${LIVE_MODEL}) mode=${msg.mode}`,
              outputSummary: 'Streaming 16kHz PCM audio proxy active (API key server-only)',
              relatedId: userUid,
              actorUid: userUid,
            });
          } catch (err) {
            console.error('Failed to connect Gemini Live API:', err instanceof Error ? err.message : err);
            safeSend({
              type: 'error',
              error: 'Live voice API unavailable; using browser speech fallback.',
              fallbackRecommended: true,
            });
          }
          return;
        }

        if (!liveSession || !sessionReady) return;

        if (msg.type === 'audio' && msg.data) {
          liveSession.sendRealtimeInput({
            audio: { data: msg.data, mimeType: 'audio/pcm;rate=16000' },
          });
        } else if (msg.type === 'text' && msg.text) {
          liveSession.sendRealtimeInput({
            text: msg.text,
          });
        }
      } catch (err) {
        console.error('Live proxy message error:', err instanceof Error ? err.message : err);
      }
    });

    clientWs.on('close', () => {
      try {
        liveSession?.close();
      } catch {
        // ignore close errors
      }
      liveSession = null;
      sessionReady = false;
    });
  });
}
