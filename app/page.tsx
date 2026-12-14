import EditorialApp from '@/components/EditorialApp';
import ErrorBoundary from '@/components/ErrorBoundary';

export default function HomePage() {
  return (
    <ErrorBoundary>
      <EditorialApp />
    </ErrorBoundary>
  );
}
