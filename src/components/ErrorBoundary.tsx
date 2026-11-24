import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw, ShieldAlert } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'Terjadi kendala tak terduga saat memuat halaman.',
    };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('[HuluGuard ErrorBoundary]', error, errorInfo);
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-dvh items-center justify-center bg-[#EDF1EA] p-5">
          <div className="w-full max-w-md rounded-3xl border border-[#DCE3D6] bg-[#F8F9F5] p-6 text-center shadow-sm">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF1EF] text-[#B34232]">
              <ShieldAlert className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="text-lg font-bold text-[#1B3B2B]">Terjadi Kendala Halaman</h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5C6F63]">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ hasError: false, errorMessage: '' });
                window.location.reload();
              }}
              className="mt-4 inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-[#1B3B2B] px-4 text-xs font-bold text-[#F8F9F5] hover:bg-[#142D20]"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Muat Ulang HuluGuard</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
