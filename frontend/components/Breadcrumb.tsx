import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TOP_LEVEL_ROUTES = new Set(['/', '/projects', '/marketplace']);

const SEGMENT_LABELS: Record<string, string> = {
  projects: 'Projects',
  credits: 'Credits',
  marketplace: 'Marketplace',
  dashboard: 'Dashboard',
  settings: 'Settings',
  profile: 'Profile',
};

function formatSegment(segment: string): string {
  const decoded = decodeURIComponent(segment);
  const known = SEGMENT_LABELS[decoded.toLowerCase()];
  if (known) return known;
  return decoded
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface BreadcrumbProps {
  /** Explicit trail (after Home). When omitted, it is derived from the URL. */
  items?: BreadcrumbItem[];
}

export default function Breadcrumb({ items }: BreadcrumbProps = {}) {
  const pathname = usePathname();

  if (!pathname) return null;

  const normalized =
    pathname.length > 1 && pathname.endsWith('/')
      ? pathname.slice(0, -1)
      : pathname;

  if (TOP_LEVEL_ROUTES.has(normalized)) return null;

  const segments = normalized.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  const crumbs: { href?: string; label: string; isCurrent: boolean }[] = items
    ? items
        .filter((item) => item.href !== '/')
        .map((item, index, all) => ({ ...item, isCurrent: index === all.length - 1 }))
    : segments.map((segment, index) => {
    const href = '/' + segments.slice(0, index + 1).join('/');
    return {
      href,
      label: formatSegment(segment),
      isCurrent: index === segments.length - 1,
    };
  });

  return (
    <nav aria-label="Breadcrumb" className="mb-4">
      <ol className="flex flex-wrap items-center gap-2 text-sm text-gray-600">
        <li>
          <Link href="/" className="hover:text-gray-900 hover:underline">
            Home
          </Link>
        </li>
        {crumbs.map((crumb) => (
          <li key={crumb.href ?? crumb.label} className="flex items-center gap-2">
            <span aria-hidden="true" className="text-gray-400">
              /
            </span>
            {crumb.isCurrent || !crumb.href ? (
              <span
                aria-current={crumb.isCurrent ? 'page' : undefined}
                className="font-medium text-gray-900"
              >
                {crumb.label}
              </span>
            ) : (
              <Link
                href={crumb.href}
                className="hover:text-gray-900 hover:underline"
              >
                {crumb.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}