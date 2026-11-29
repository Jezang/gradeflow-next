import {randomBytes} from 'node:crypto';
import {studentAdminServices, studentServerEnabled} from '../../../../lib/student-admin-sdk';
import {readStudentNumber, requireStudentIdentity, withStudentCredentialOperation} from '../../../../lib/student-credential-server';
import {studentLoginAlias} from '../../../../lib/student-login-identity';
import {hashStudentPassword, studentAliasKey, verifyStudentPassword} from '../../../../lib/student-password';
import {studentSignInBackend} from '../../../../lib/student-sign-in-server';

export const runtime = 'nodejs';

const json = (body: object, status: number) =>
  Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});
const validId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
const validVersion = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);
const validPassword = (v: unknown): v is string => typeof v === 'string' && v.length >= 10 && v.length <= 128;

async function readBody(request: Request): Promise<unknown> {
  const stream = request.body?.getReader();
  if (!stream) throw Error('Missing body');
  const decoder = new TextDecoder('utf-8', {fatal: true});
  let bytes = 0, body = '';
  try {
    while (true) {
      const {done, value} = await stream.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 4096) throw Error('Request too large');
      body += decoder.decode(value, {stream: true});
    }
    return JSON.parse(body + decoder.decode());
  } finally {
    await stream.cancel().catch(() => {});
  }
}

export async function POST(request: Request) {
  if (!studentServerEnabled() || process.env.NEXT_PUBLIC_STUDENT_PORTAL_ENABLED !== 'true') {
    return json({error: 'Unavailable'}, 503);
  }
  const token = request.headers.get('authorization')?.match(/^Bearer ([^\s]+)$/i)?.[1];
  if (!token) return json({error: 'Authentication required'}, 401);
  const body = await readBody(request).catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({error: 'Invalid request'}, 400);
  const input = body as Record<string, unknown>;
  const {currentPassword, newPassword} = input;
  if (Object.keys(input).length !== 2 || !validPassword(currentPassword) ||
      !validPassword(newPassword) || currentPassword === newPassword) {
    return json({error: 'Invalid request'}, 400);
  }

  try {
    const {auth, db} = studentAdminServices();
    const identity = await auth.verifyIdToken(token, true).catch(() => null);
    if (!identity || identity.firebase.sign_in_provider !== 'custom' ||
        !validId(identity.uid) || !validVersion(identity.gradeflowStudentSession) ||
        identity.admin === true || identity.studentPublisher === true) {
      return json({error: 'Authentication required'}, 401);
    }

    const uid = identity.uid, version = identity.gradeflowStudentSession;
    const bindingRef = db.doc('studentPortalBindings/' + uid);
    const first = (await bindingRef.get()).data();
    const sid = first?.studentId;
    if (!validId(sid) || first?.uid !== uid || first?.active !== true ||
        first?.credentialVersion !== version) return json({error: 'Forbidden'}, 403);
    const config = db.doc('portalConfig/student');
    const studentRef = db.doc('students/' + sid);
    const ownerRef = db.doc('studentPortalOwners/' + sid);
    const bindingMatches = (record: FirebaseFirestore.DocumentData | undefined) => {
      const minAuthTime = record?.minAuthTime ?? 0;
      return record?.uid === uid && record?.studentId === sid && record?.active === true &&
        record?.credentialVersion === version && Number.isInteger(minAuthTime) && minAuthTime >= 0 &&
        identity.auth_time >= minAuthTime;
    };

    return await withStudentCredentialOperation(db, sid, async () => {
      const alias = studentLoginAlias(await readStudentNumber(db, sid));
      const account = await requireStudentIdentity(auth, db, uid, alias);
      if (account.disabled || !(await studentSignInBackend(auth, db).enabled())) {
        return json({error: 'Forbidden'}, 403);
      }
      const key = studentAliasKey(alias);
      const verifierRef = db.doc('studentPortalLoginVerifiers/' + key);
      // Reuse the sign-in rate limits and password verifier; no client access to hashes.
      const attempt = await studentSignInBackend(auth, db).takeAttempt(key);
      if (attempt === 'limited') return json({error: 'Try again later'}, 429);
      const match = await verifyStudentPassword(currentPassword, attempt ?? undefined);
      if (!match || !attempt || attempt.uid !== uid || attempt.version !== version) {
        return json({error: 'Forbidden'}, 403);
      }

      const replacement = await hashStudentPassword(newPassword);
      const nextVersion = randomBytes(16).toString('hex');
      // All ownership, gate and credential checks are repeated in the same transaction.
      const changed = await db.runTransaction(async tx => {
        const [settings, source, binding, owner, credential] = await tx.getAll(
          config, studentRef, bindingRef, ownerRef, verifierRef);
        const row = source.data(), previous = credential.data();
        if (settings.data()?.enabled !== true || row?.active !== true || typeof row.code !== 'string' ||
            studentLoginAlias(row.code) !== alias || !bindingMatches(binding.data()) ||
            owner.get('uid') !== uid || owner.get('studentId') !== sid ||
            previous?.uid !== uid || previous?.studentId !== sid ||
            previous?.hash !== attempt.hash || previous?.salt !== attempt.salt) return false;
        tx.update(bindingRef, {credentialVersion: nextVersion});
        tx.set(verifierRef, {...replacement, uid, studentId: sid});
        tx.set(db.doc('studentPortalAccountAudit/' + uid), {
          actorUid: uid, studentId: sid, active: true, action: 'self-change', updatedAt: Date.now(),
        });
        return true;
      });
      if (!changed) return json({error: 'Forbidden'}, 403);

      // Old sessions fail the existing credential-version checks even if revocation fails.
      const refreshTokensRevoked = await auth.revokeRefreshTokens(uid).then(() => true, () => false);
      return json({ok: true, refreshTokensRevoked}, 200);
    });
  } catch {
    return json({error: 'Unavailable'}, 503);
  }
}
