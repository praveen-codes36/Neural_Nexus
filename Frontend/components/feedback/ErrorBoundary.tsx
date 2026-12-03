import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Button } from '../ui/Button';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected rendering error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          className="bg-white border border-[#C0392B]/40 rounded-lg p-6 max-w-xl mx-auto my-8"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-[#C0392B] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[#0B2545]">
                {this.props.fallbackTitle ?? 'Module Render Error'}
              </h2>
              <p className="text-sm text-[#64748B] mt-1">{this.state.errorMessage}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Retry Module
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
