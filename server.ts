import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { type AuthedRequest, rateLimitByUser, requireAdmin, requireAuth } from './server/authMiddleware.ts';
import { dispatchToAgent } from './server/orchestrator.ts';
import {
  addAgentLog,
  addSafetyReport,
  checkMarketplaceRateLimit,
  getAgentLogs,
  getAllFlagRecords,
  getAllSafetyReports,
  getSeededMarketplaceData,
  getSeededWorkersPublic,
  loadDemoData,
  resetDemoData,
  setFlagStatusByAdmin,
  updateSafetyReportStatus,
} from './server/store.ts';
import { attachLiveVoiceProxy } from './server/liveVoiceProxy.ts';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  attachLiveVoiceProxy(server);

  const agentLimiter = rateLimitByUser(45, 60_000);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'e-mazdoor-center',
      timestamp: new Date().toISOString(),
    });
  });

  // Public-safe seeded worker catalog (ZERO privateWageMin, ZERO phone PII)
  app.get('/api/workers/seeded', requireAuth, (_req, res) => {
    res.json({ workers: getSeededWorkersPublic() });
  });

  // Live Agent Activity logs for the collapsible Agent Activity panel
  app.get('/api/logs', requireAuth, (_req, res) => {
    res.json({ logs: getAgentLogs(80) });
  });

  // Agent 1: Onboarding Agent (Worker Voice Profile)
  app.post('/api/agents/onboarding', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const { transcript, currentDraft, workerName, language } = req.body ?? {};
      if (typeof transcript !== 'string' || transcript.trim().length === 0) {
        res.status(400).json({ error: 'Transcript is required', messageUr: 'براہ کرم کچھ بولیں یا لکھیں۔' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'onboarding',
        payload: {
          transcript: transcript.slice(0, 600),
          currentDraft: currentDraft || { skills: [], availability: [] },
          workerName: typeof workerName === 'string' ? workerName.slice(0, 100) : 'Mazdoor',
          language: language === 'en' ? 'en' : 'ur',
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Onboarding agent error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Onboarding agent failed',
        messageUr: 'آواز سمجھنے میں مسئلہ آیا۔ براہ کرم دوبارہ بولیں یا نیچے بٹن سے فارم بھریں۔',
      });
    }
  });

  // Agent 2: Job Intake Agent (Contractor Voice Job Post)
  app.post('/api/agents/job-intake', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const { transcript, currentDraft, contractorCity, language } = req.body ?? {};
      if (typeof transcript !== 'string' || transcript.trim().length === 0) {
        res.status(400).json({ error: 'Transcript is required', messageUr: 'براہ کرم کام کی تفصیل بولیں یا لکھیں۔' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'job_intake',
        payload: {
          transcript: transcript.slice(0, 600),
          currentDraft: currentDraft || {},
          contractorCity: contractorCity === 'Lahore' ? 'Lahore' : 'Karachi',
          language: language === 'en' ? 'en' : 'ur',
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Job intake agent error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Job intake agent failed',
        messageUr: 'کام سمجھنے میں مسئلہ آیا۔ براہ کرم دوبارہ بولیں یا فارم استعمال کریں۔',
      });
    }
  });

  // Agent 3: Matching Agent
  app.post('/api/agents/matching', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const { jobId, job, firestoreWorkers } = req.body ?? {};
      if (!jobId || !job?.skill || !job?.area || !job?.city) {
        res.status(400).json({ error: 'Valid job payload required', messageUr: 'کام کی تفصیل نامکمل ہے۔' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'matching',
        payload: {
          jobId: String(jobId).slice(0, 128),
          job: {
            skill: job.skill,
            area: String(job.area).slice(0, 100),
            city: job.city === 'Lahore' ? 'Lahore' : 'Karachi',
            date: String(job.date || new Date().toISOString().slice(0, 10)).slice(0, 20),
            headcount: Math.max(1, Math.min(50, Number(job.headcount) || 1)),
            offeredWage: Math.max(500, Math.min(30000, Number(job.offeredWage) || 2500)),
          },
          firestoreWorkers: Array.isArray(firestoreWorkers) ? firestoreWorkers.slice(0, 100) : [],
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Matching agent error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Matching failed',
        messageUr: 'مزدور تلاش کرنے میں مسئلہ آیا۔ دوبارہ کوشش کریں۔',
      });
    }
  });

  // Agent 4: Negotiation Agent — Start
  app.post('/api/agents/negotiation/start', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const b = req.body ?? {};
      if (!b.negotiationId || !b.offerId || !b.jobId || !b.workerId || !b.contractorId) {
        res.status(400).json({ error: 'Missing negotiation parameters', messageUr: 'مذاکرات کی تفصیل نامکمل ہے۔' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'negotiation_start',
        payload: {
          negotiationId: String(b.negotiationId).slice(0, 128),
          offerId: String(b.offerId).slice(0, 128),
          jobId: String(b.jobId).slice(0, 128),
          workerId: String(b.workerId).slice(0, 128),
          workerName: String(b.workerName || 'Mazdoor').slice(0, 100),
          contractorId: String(b.contractorId).slice(0, 128),
          contractorName: String(b.contractorName || 'Contractor').slice(0, 100),
          offeredWage: Math.max(500, Math.min(30000, Number(b.offeredWage) || 2500)),
          startTime: String(b.startTime || '08:00').slice(0, 15),
          date: String(b.date || new Date().toISOString().slice(0, 10)).slice(0, 20),
          contractorMaxBudget: typeof b.contractorMaxBudget === 'number' ? b.contractorMaxBudget : undefined,
          workerMinWage: typeof b.workerMinWage === 'number' ? b.workerMinWage : undefined,
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Negotiation start error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Negotiation start failed',
        messageUr: 'بات چیت شروع کرنے میں مسئلہ آیا۔ دوبارہ کوشش کریں۔',
      });
    }
  });

  // Agent 4: Negotiation Agent — Step
  app.post('/api/agents/negotiation/step', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const b = req.body ?? {};
      if (!b.negotiationId || (b.role !== 'worker' && b.role !== 'contractor')) {
        res.status(400).json({ error: 'Invalid negotiation turn payload', messageUr: 'درخواست درست نہیں ہے۔' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'negotiation_step',
        payload: {
          negotiationId: String(b.negotiationId).slice(0, 128),
          role: b.role,
          utterance: typeof b.utterance === 'string' ? b.utterance.slice(0, 400) : '',
          directAction: b.directAction,
          directWage: typeof b.directWage === 'number' ? b.directWage : undefined,
          termsPatch: b.termsPatch,
          workerMinWage: typeof b.workerMinWage === 'number' ? b.workerMinWage : undefined,
          contractorMaxBudget: typeof b.contractorMaxBudget === 'number' ? b.contractorMaxBudget : undefined,
          jobDate: typeof b.jobDate === 'string' ? b.jobDate : undefined,
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Negotiation step error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Negotiation turn failed',
        messageUr: 'جواب سمجھنے میں مسئلہ آیا۔ دوبارہ کوشش کریں۔',
      });
    }
  });

  // Agent 4: Negotiation Agent — Demo Mode simulated worker reply
  app.post('/api/agents/negotiation/demo-worker-turn', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const { negotiationId, jobDate } = req.body ?? {};
      if (!negotiationId) {
        res.status(400).json({ error: 'negotiationId required' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'negotiation_demo_worker',
        payload: {
          negotiationId: String(negotiationId).slice(0, 128),
          jobDate: typeof jobDate === 'string' ? jobDate : undefined,
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Demo worker turn error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Demo turn failed',
        messageUr: 'ڈیمو مزدور کا جواب حاصل نہیں ہو سکا۔',
      });
    }
  });

  // Agent 5: Trust Agent — Rating & Auto-flagging
  app.post('/api/agents/trust/rate', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const b = req.body ?? {};
      if (!b.dealId || !b.targetUid || typeof b.stars !== 'number') {
        res.status(400).json({ error: 'dealId, targetUid, and stars are required' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'trust_rate',
        payload: {
          dealId: String(b.dealId).slice(0, 128),
          targetUid: String(b.targetUid).slice(0, 128),
          targetName: String(b.targetName || 'User').slice(0, 100),
          targetRole: b.targetRole === 'contractor' ? 'contractor' : 'worker',
          stars: Number(b.stars),
          comment: typeof b.comment === 'string' ? b.comment.slice(0, 500) : '',
          wasNoShow: Boolean(b.wasNoShow),
          previousAvgRating: Number(b.previousAvgRating) || 0,
          previousRatingCount: Number(b.previousRatingCount) || 0,
          previousJobsCompleted: Number(b.previousJobsCompleted) || 0,
          previousNoShows: Number(b.previousNoShows) || 0,
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Trust rating error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Trust rating failed',
        messageUr: 'ریٹنگ محفوظ کرنے میں مسئلہ آیا۔',
      });
    }
  });

  // Agent 5: Trust Agent — Dispute Mediation
  app.post('/api/agents/trust/dispute', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const b = req.body ?? {};
      if (!b.dealId || !Array.isArray(b.statements) || b.statements.length === 0) {
        res.status(400).json({ error: 'dealId and statements are required' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'trust_dispute',
        payload: {
          dealId: String(b.dealId).slice(0, 128),
          workerId: String(b.workerId || '').slice(0, 128),
          workerName: String(b.workerName || 'Worker').slice(0, 100),
          contractorId: String(b.contractorId || '').slice(0, 128),
          contractorName: String(b.contractorName || 'Contractor').slice(0, 100),
          finalWage: Number(b.finalWage) || 2500,
          statements: b.statements.slice(0, 10),
          againstUid: String(b.againstUid || '').slice(0, 128),
          againstName: String(b.againstName || 'User').slice(0, 100),
          againstRole: b.againstRole === 'contractor' ? 'contractor' : 'worker',
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Trust dispute error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Dispute mediation failed',
        messageUr: 'مسئلہ درج کرنے میں دقت آئی۔ دوبارہ کوشش کریں۔',
      });
    }
  });

  // ================= LIVE JOB MARKETPLACE ROUTES =================

  // Seeded Karachi & Lahore demo listings + demo conversations
  app.get('/api/marketplace/seeded', requireAuth, (_req, res) => {
    res.json(getSeededMarketplaceData());
  });

  // Listing Assistant Agent (voice autofill + live market pay hint & validation)
  app.post('/api/agents/listing-assistant', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const { mode, transcript, draft, contractorCity, language } = req.body ?? {};
      if (mode === 'voice_fill') {
        if (typeof transcript !== 'string' || transcript.trim().length === 0) {
          res.status(400).json({ error: 'Transcript is required', messageUr: 'براہ کرم کام کی تفصیل بولیں یا لکھیں۔' });
          return;
        }
        const result = await dispatchToAgent({
          type: 'listing_voice_fill',
          payload: {
            transcript: transcript.slice(0, 800),
            currentDraft: draft || {},
            contractorCity: contractorCity === 'Lahore' ? 'Lahore' : 'Karachi',
            language: language === 'en' ? 'en' : 'ur',
            actorUid: req.user!.uid,
          },
        });
        res.json(result);
        return;
      }

      const result = await dispatchToAgent({
        type: 'listing_draft_check',
        payload: {
          draft: draft || {},
          language: language === 'en' ? 'en' : 'ur',
          actorUid: req.user!.uid,
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Listing assistant error:', err);
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Listing assistant failed',
        messageUr: 'اشتہار کی جانچ میں مسئلہ آیا۔ براہ کرم دوبارہ کوشش کریں۔',
      });
    }
  });

  // Trust Agent — Scan Job Listing before publishing/editing
  app.post('/api/agents/trust/scan-listing', requireAuth, agentLimiter, async (req: AuthedRequest, res) => {
    try {
      const b = req.body ?? {};
      const result = await dispatchToAgent({
        type: 'trust_scan_listing',
        payload: {
          jobId: String(b.jobId || 'draft').slice(0, 128),
          title: String(b.title || '').slice(0, 200),
          description: String(b.description || '').slice(0, 1200),
          wageMin: Number(b.wageMin) || 0,
          wageMax: Number(b.wageMax) || 0,
          wageType: b.wageType === 'hourly' || b.wageType === 'fixed' ? b.wageType : 'daily',
          actorUid: req.user!.uid,
          actorName: String(b.actorName || 'Contractor').slice(0, 100),
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Trust scan listing error:', err);
      res.status(500).json({ error: 'Listing safety check failed', messageUr: 'حفاظتی جانچ مکمل نہ ہو سکی۔' });
    }
  });

  // Trust Agent — Scan & mask chat message + enforce 20 msgs/min rate limit
  app.post('/api/agents/trust/scan-message', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const rate = checkMarketplaceRateLimit('send_message', req.user!.uid);
      if (!rate.allowed) {
        res.status(429).json({ error: rate.reasonEn, messageUr: rate.reasonUr });
        return;
      }
      const b = req.body ?? {};
      if (!b.conversationId || typeof b.text !== 'string' || b.text.trim().length === 0) {
        res.status(400).json({ error: 'conversationId and text are required' });
        return;
      }
      const result = await dispatchToAgent({
        type: 'trust_scan_message',
        payload: {
          conversationId: String(b.conversationId).slice(0, 128),
          text: b.text.slice(0, 600),
          messageIndex: Math.max(0, Number(b.messageIndex) || 0),
          phoneAlreadyShared: Boolean(b.phoneAlreadyShared),
          actorUid: req.user!.uid,
          actorName: String(b.actorName || 'User').slice(0, 100),
          actorRole: b.actorRole === 'contractor' ? 'contractor' : 'worker',
        },
      });
      res.json(result);
    } catch (err) {
      console.error('Trust scan message error:', err);
      res.status(500).json({ error: 'Message check failed', messageUr: 'پیغام کی جانچ نہ ہو سکی۔' });
    }
  });

  // Anti-spam rate limit check before publishing a listing or applying
  app.post('/api/marketplace/check-rate-limit', requireAuth, (req: AuthedRequest, res) => {
    const { action, currentOpenCount } = req.body ?? {};
    if (action !== 'publish_listing' && action !== 'apply_job') {
      res.status(400).json({ error: 'Invalid rate limit action' });
      return;
    }
    const result = checkMarketplaceRateLimit(action, req.user!.uid, Number(currentOpenCount) || 0);
    if (!result.allowed) {
      res.status(429).json({ allowed: false, error: result.reasonEn, messageUr: result.reasonUr });
      return;
    }
    res.json({ allowed: true });
  });

  // Safety report submission (mirrors Firestore report into Admin console queue)
  app.post('/api/marketplace/report', requireAuth, agentLimiter, (req: AuthedRequest, res) => {
    const { targetType, targetId, reason, details } = req.body ?? {};
    if (!['job', 'user', 'conversation'].includes(targetType) || !targetId || !reason) {
      res.status(400).json({ error: 'targetType, targetId, and reason are required' });
      return;
    }
    const rec = addSafetyReport({
      reporterId: req.user!.uid,
      targetType,
      targetId: String(targetId).slice(0, 128),
      reason: String(reason).slice(0, 200),
      details: typeof details === 'string' ? details.slice(0, 500) : '',
    });
    res.json({ report: rec });
  });

  // Admin routes (strictly guarded by requireAdmin)
  app.get('/api/admin/flags', requireAuth, requireAdmin, (_req, res) => {
    res.json({
      flags: getAllFlagRecords(),
      reports: getAllSafetyReports(),
      seededCount: getSeededWorkersPublic().length,
      seededListingsCount: getSeededMarketplaceData().listings.length,
    });
  });

  app.post('/api/admin/reports/update', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { reportId, status } = req.body ?? {};
    if (!reportId || (status !== 'reviewed' && status !== 'dismissed')) {
      res.status(400).json({ error: 'reportId and valid status required' });
      return;
    }
    const updated = updateSafetyReportStatus(String(reportId), status);
    if (!updated) {
      res.status(404).json({ error: 'Report not found' });
      return;
    }
    res.json({ report: updated });
  });

  app.post('/api/admin/flags/update', requireAuth, requireAdmin, (req: AuthedRequest, res) => {
    const { uid, flagged, reason, name, role } = req.body ?? {};
    if (!uid || typeof flagged !== 'boolean') {
      res.status(400).json({ error: 'uid and boolean flagged are required' });
      return;
    }
    const updated = setFlagStatusByAdmin(
      String(uid).slice(0, 128),
      flagged,
      typeof reason === 'string' ? reason.slice(0, 300) : undefined,
      typeof name === 'string' ? name.slice(0, 100) : undefined,
      role === 'contractor' ? 'contractor' : 'worker'
    );
    addAgentLog({
      agentName: 'TrustAgent',
      action: flagged ? 'admin_confirm_flag' : 'admin_clear_flag',
      inputSummary: `Admin ${flagged ? 'confirmed' : 'cleared'} flag for ${updated.name}`,
      outputSummary: `User ${updated.uid} flagged=${updated.flagged}`,
      relatedId: updated.uid,
      actorUid: req.user!.uid,
    });
    res.json({ record: updated });
  });

  app.post('/api/admin/demo/load', requireAuth, requireAdmin, (_req, res) => {
    res.json(loadDemoData());
  });

  app.post('/api/admin/demo/reset', requireAuth, requireAdmin, (_req, res) => {
    res.json(resetDemoData());
  });

  // Frontend serving: Vite middleware in development, static dist/ in production
  const distPath = path.resolve(import.meta.dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.NODE_ENV !== 'development' && fs.existsSync(path.join(distPath, 'index.html')));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`E Mazdoor Center server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
