import admin from 'firebase-admin';
import crypto from 'crypto';

function getAdminApp() {
  if (admin.apps.length) return admin.app();
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY;
  if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_KEY 환경변수가 없습니다.');
  return admin.initializeApp({ credential: admin.credential.cert(JSON.parse(raw)) });
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  try {
    getAdminApp();
    const db = admin.firestore();

    const { idToken, teamId, password, name } = req.body || {};
    if (!idToken || !teamId || !password || !name) {
      return res.status(400).json({ error: '입력값이 부족합니다.' });
    }
    const decoded = await admin.auth().verifyIdToken(idToken);

    const [secret, hospital] = await Promise.all([
      db.doc(`hospitalSecrets/${teamId}`).get(),
      db.doc(`hospitalNames/${teamId}`).get()
    ]);
    if (!secret.exists || !hospital.exists) {
      return res.status(404).json({ error: '등록되지 않은 병원(팀 코드)입니다.' });
    }

    const a = Buffer.from(sha(`${teamId}|${password}`));
    const b = Buffer.from(String(secret.data().passwordHash || '').trim());
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(403).json({ error: '병원 비밀번호가 올바르지 않습니다.' });
    }

    const ref = db.doc(`staff/${decoded.uid}`);
    if ((await ref.get()).exists) return res.status(409).json({ error: '이미 가입된 계정입니다.' });

    await ref.set({
      name: String(name).replace(/\s+/g, ''),
      teamId,
      role: 'staff',
      hospitalName: hospital.data().name,
      email: decoded.email || ''
    });
    return res.json({ ok: true });
  } catch (err) {
    return res.status(500).json({ error: '서버 오류: ' + err.message });
  }
}