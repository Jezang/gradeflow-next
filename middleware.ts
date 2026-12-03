import {NextRequest, NextResponse} from 'next/server';

// Hosted synthetic demo only. Production and emulator behavior are unchanged.
// This is a web ingress guard, not a substitute for Firestore IAM or Rules.
const demoRoutes = new Set([
  '/staging/academic-demo', '/staging/attendance-history',
  '/staging/exam-manager', '/staging/exam-monitor',
  '/staging/exam-results', '/staging/merit-approval',
  '/staging/online-exam-demo', '/staging/qr-merit',
]);

export function middleware(request: NextRequest) {
  if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'preview' ||
      process.env.GRADEFLOW_ACADEMIC_UI_DEMO !== 'true') return NextResponse.next();

  const path = request.nextUrl.pathname;
  const read = request.method === 'GET' || request.method === 'HEAD';
  const asset = path.startsWith('/_next/static/') || path === '/favicon.ico';
  if (!read || (!asset && !demoRoutes.has(path))) {
    return new NextResponse(null, {status: 404, headers: {
      'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
    }});
  }

  const response = NextResponse.next();
  if (!asset) {
    // Synthetic demo interactions are local. Block browser connections to external
    // Firebase, Sheets and other services; this does not restrict independent clients.
    response.headers.set('Content-Security-Policy', "connect-src 'self'; form-action 'none'; base-uri 'self'");
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  }
  return response;
}
