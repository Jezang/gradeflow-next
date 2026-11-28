import {studentAdminServices} from '../../../../lib/student-admin-sdk';
import {firebaseMode, firebaseWebConfig} from '../../../../lib/firebase-target';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const stagingProject = 'radeflow-next-staging';
const headers = {'Cache-Control': 'no-store'};

export async function GET() {
  if (process.env.VERCEL !== '1' || process.env.VERCEL_ENV !== 'preview') {
    return new Response(null, {status: 404, headers});
  }

  try {
    if (firebaseMode === 'preview' &&
        firebaseWebConfig().projectId === stagingProject &&
        process.env.STUDENT_PORTAL_PROJECT_ID === stagingProject) {
      const {db} = studentAdminServices();
      await db.doc('portalConfig/student').get();
      return Response.json({ok: true}, {headers});
    }
  } catch {
    // Keep Firebase errors and credential metadata out of the response.
  }

  return Response.json({ok: false}, {status: 503, headers});
}
