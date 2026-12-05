import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Ocorreu um erro inesperado na interface.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('[Kortex ErrorBoundary]', error, info.componentStack);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="min-h-screen w-full flex items-center justify-center p-6"
        style={{ background: '#16222a', color: '#dceae5' }}
      >
        <div
          className="max-w-md w-full rounded-2xl p-6 space-y-4 border shadow-2xl text-center"
          style={{
            background: '#1c2b35',
            borderColor: 'rgba(220, 234, 229, 0.14)',
          }}
        >
          <img
            src="/assets/kortex/avatar.svg"
            alt="Kortex"
            className="w-14 h-14 mx-auto rounded-2xl shadow"
          />
          <h1 className="text-lg font-bold">Algo saiu do esperado no Kortex</h1>
          <p className="text-xs opacity-80 leading-relaxed break-words">
            {this.state.message}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
              style={{ borderColor: 'rgba(220, 234, 229, 0.25)' }}
            >
              Tentar novamente
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer"
              style={{ background: '#5eead4', color: '#16222a' }}
            >
              Recarregar Kortex
            </button>
          </div>
        </div>
      </div>
    );
  }
}
