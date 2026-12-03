import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected error occurred' };
  }

  componentDidCatch(error: Error) {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#D7E8FA] flex items-center justify-center p-5">
          <div className="w-full max-w-md bg-white rounded-[20px] p-6 text-center space-y-5 shadow-sheet animate-card-in">
            <div className="mx-auto w-14 h-14 rounded-full bg-[#E5484D]/10 text-[#E5484D] flex items-center justify-center">
              <AlertTriangle className="w-7 h-7" strokeWidth={2} />
            </div>
            <h2 className="type-heading text-[#292D3A]">کچھ غلط ہو گیا / Something went wrong</h2>
            <p className="type-caption text-[#292D3A]/65 break-words">
              {this.state.message.slice(0, 260)}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, message: '' });
                window.location.reload();
              }}
              className="w-full min-h-[64px] rounded-[16px] bg-[#3B1EFF] text-white type-body font-medium flex items-center justify-center gap-2 active:scale-[0.98] transition-transform"
            >
              <RotateCcw className="w-5 h-5" strokeWidth={2} />
              <span>دوبارہ کوشش کریں / Reload App</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
