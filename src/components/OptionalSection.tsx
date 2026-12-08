import { Component, lazy, Suspense, type ComponentType, type ReactNode } from 'react';

class ModuleLoadError extends Error {}

export function lazySection<Props>(load: () => Promise<ComponentType<Props>>) {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (cause) {
      throw new ModuleLoadError('The module could not be loaded.', { cause });
    }
  });
}

interface BoundaryProps {
  label: string;
  loading: ReactNode;
  children: ReactNode;
}

interface BoundaryState {
  failure: 'load' | 'render' | null;
}

export class OptionalSection extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { failure: null };

  static getDerivedStateFromError(error: unknown): BoundaryState {
    return { failure: error instanceof ModuleLoadError ? 'load' : 'render' };
  }

  render() {
    const { label, children, loading } = this.props;
    const { failure } = this.state;
    if (!failure) return <Suspense fallback={loading}>{children}</Suspense>;

    const needsReload = failure === 'load';
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center text-xs">
        <p role="alert" className="text-amber-300">
          {label} unavailable.{' '}
          {needsReload ? 'Reload the page to try loading it again.' : 'Try opening it again.'}
        </p>
        <button
          type="button"
          className="pointer-events-auto cursor-pointer rounded-md border border-slate-600 bg-slate-800 px-2.5 py-1 text-slate-100 hover:bg-slate-700"
          onClick={() =>
            needsReload ? window.location.reload() : this.setState({ failure: null })
          }
        >
          {needsReload ? 'Reload Page' : `Retry ${label}`}
        </button>
      </div>
    );
  }
}
