import {
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError, testConnection } from '../firebase';
import {
  DEMO_PROTOTYPE_ACCOUNTS,
  deriveNameFromEmail,
  deterministicHex6,
  resolveLocalPrototypeAuth,
  savePersistedPrototypeAuth,
} from '../storage/prototypeOfflineStore';
import type {
  CommunityPost,
  GroupVerificationSession,
  PrototypeAuthSession,
  PrototypeUserRole,
  StewardLeaderboardEntry,
  VerificationStatus,
} from '../types/prototype';
import { compressDataUrlForCloud } from '../utils/imageCapture';
import { SAMPLE_STEWARDS_LEADERBOARD } from '../utils/prototypeDomain';

function mapFirebaseAuthErrorMessage(err: unknown): {
  code: string;
  message: string;
  isProviderDisabled: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const codeMatch = raw.match(/auth\/[a-z0-9-]+/i);
  const code = codeMatch ? codeMatch[0].toLowerCase() : 'auth/unknown';

  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      isProviderDisabled: true,
      message:
        'Metode Email/Password belum aktif di server autentikasi. Gunakan Masuk dengan Google atau Akses Cepat Demo.',
    };
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Email atau kata sandi tidak cocok. Periksa kembali atau gunakan Masuk dengan Google.',
    };
  }
  if (code === 'auth/user-not-found') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Akun email belum terdaftar. Silakan pilih Daftar sekarang.',
    };
  }
  if (code === 'auth/email-already-in-use') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Email ini sudah terdaftar. Silakan masuk menggunakan kata sandi atau Google.',
    };
  }
  if (code === 'auth/weak-password') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Kata sandi minimal terdiri dari 6 karakter.',
    };
  }
  if (code === 'auth/invalid-email') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Format alamat email tidak valid.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      isProviderDisabled: false,
      message:
        'Pop-up Google diblokir oleh browser. Izinkan pop-up untuk situs ini lalu ketuk Masuk dengan Google lagi.',
    };
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code,
      isProviderDisabled: false,
      message:
        'Proses masuk Google dibatalkan sebelum selesai. Ketuk Masuk dengan Google lagi jika ingin melanjutkan.',
    };
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      isProviderDisabled: false,
      message:
        'Domain ini belum terdaftar untuk Google Sign-In. Tambahkan domain di pengaturan autentikasi atau gunakan Email / Demo.',
    };
  }
  if (code === 'auth/too-many-requests') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Terlalu banyak percobaan masuk. Tunggu beberapa saat lalu coba lagi.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      isProviderDisabled: false,
      message: 'Koneksi internet tidak stabil. Aplikasi beralih ke mode offline.',
    };
  }
  return {
    code,
    isProviderDisabled: false,
    message: 'Gagal autentikasi akun. Periksa koneksi lalu coba lagi.',
  };
}

export async function initializeFirebaseConnectionCheck(): Promise<void> {
  await testConnection();
}

export function subscribeToFirebaseAuthChanges(
  callback: (user: FirebaseUser | null) => void
): Unsubscribe {
  return onAuthStateChanged(auth, callback);
}

export async function signOutFromFirebase(): Promise<void> {
  try {
    if (auth.currentUser) {
      await signOut(auth);
    }
  } catch {
    // Ignore offline sign-out errors
  }
}

export async function sendPasswordResetFirebase(
  email: string
): Promise<{ ok: boolean; message: string }> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      ok: false,
      message: 'Masukkan alamat email yang valid terlebih dahulu untuk mengirim tautan reset kata sandi.',
    };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      message: 'Tidak ada koneksi internet. Sambungkan internet untuk mengirim email reset kata sandi.',
    };
  }
  try {
    await sendPasswordResetEmail(auth, cleanEmail);
    return {
      ok: true,
      message: `Tautan atur ulang kata sandi telah dikirim ke ${cleanEmail}. Periksa kotak masuk atau folder spam.`,
    };
  } catch (err) {
    const mapped = mapFirebaseAuthErrorMessage(err);
    return { ok: false, message: mapped.message };
  }
}

export async function syncUserProfileToFirestore(
  session: PrototypeAuthSession
): Promise<boolean> {
  const uid = auth.currentUser?.uid || session.firebase_uid;
  if (!uid || !auth.currentUser || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }

  const nowIso = new Date().toISOString();
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;

  try {
    const userDocRef = doc(db, 'users', uid);
    const existingSnap = await getDoc(userDocRef);
    const existingData = existingSnap.exists() ? existingSnap.data() : null;
    const existingCreatedAt =
      existingData && typeof existingData.createdAt === 'string'
        ? (existingData.createdAt as string)
        : nowIso;
    const preservedHikerId =
      session.hiker_id ||
      (existingData && typeof existingData.hikerId === 'string' && existingData.hikerId) ||
      `HGR-${deterministicHex6(`PENDAKI:${session.email}`)}`;
    const preservedPostName =
      session.post_name ||
      (existingData && typeof existingData.postName === 'string' && existingData.postName) ||
      '';

    await setDoc(userDocRef, {
      uid,
      hikerId: preservedHikerId.slice(0, 40),
      displayName: session.display_name.slice(0, 120),
      role: session.role,
      trustScore: Math.max(0, Math.min(5, Number(session.trust_score ?? 5.0))),
      verifiedHikesCount: Math.max(0, Math.round(session.verified_hikes_count ?? 0)),
      plusOneCount: Math.max(0, Math.round(session.plus_one_count ?? 0)),
      reviewViolationCount: Math.max(0, Math.round(session.review_violation_count ?? 0)),
      bio: (session.bio ?? '').slice(0, 220),
      postName: preservedPostName.slice(0, 120),
      city: (session.city ?? '').slice(0, 120),
      isDemo: Boolean(session.is_demo),
      createdAt: existingCreatedAt,
      updatedAt: nowIso,
    });

    await setDoc(doc(db, 'users', uid, 'private', 'info'), {
      email: session.email.slice(0, 180),
      phone: (session.phone ?? '').slice(0, 40),
      emergencyContact: (session.emergency_contact ?? '').slice(0, 180),
      notifyDiscrepancy: Boolean(session.notify_discrepancy ?? true),
      updatedAt: nowIso,
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `${userPath} | ${privatePath}`);
    return false;
  }
}

export function subscribeToUserProfileFromFirestore(
  uid: string,
  onProfileUpdate: (updates: Partial<PrototypeAuthSession>) => void
): Unsubscribe | null {
  if (!uid || !auth.currentUser) return null;

  const unsubPublic = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      const updates: Partial<PrototypeAuthSession> = {};
      if (typeof d.displayName === 'string' && d.displayName.trim()) {
        updates.display_name = d.displayName.trim();
      }
      if (typeof d.hikerId === 'string' && d.hikerId.trim()) {
        updates.hiker_id = d.hikerId.trim();
      }
      if (typeof d.bio === 'string') updates.bio = d.bio;
      if (typeof d.city === 'string') updates.city = d.city;
      if (typeof d.postName === 'string' && d.postName.trim()) {
        updates.post_name = d.postName.trim();
      }
      if (typeof d.trustScore === 'number') updates.trust_score = d.trustScore;
      if (typeof d.verifiedHikesCount === 'number') {
        updates.verified_hikes_count = d.verifiedHikesCount;
      }
      if (typeof d.plusOneCount === 'number') updates.plus_one_count = d.plusOneCount;
      if (typeof d.reviewViolationCount === 'number') {
        updates.review_violation_count = d.reviewViolationCount;
      }
      onProfileUpdate(updates);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${uid}`);
    }
  );

  const unsubPrivate = onSnapshot(
    doc(db, 'users', uid, 'private', 'info'),
    (snap) => {
      if (!snap.exists()) return;
      const p = snap.data();
      const updates: Partial<PrototypeAuthSession> = {};
      if (typeof p.phone === 'string') updates.phone = p.phone;
      if (typeof p.emergencyContact === 'string') {
        updates.emergency_contact = p.emergencyContact;
      }
      if (typeof p.notifyDiscrepancy === 'boolean') {
        updates.notify_discrepancy = p.notifyDiscrepancy;
      }
      onProfileUpdate(updates);
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `users/${uid}/private/info`);
    }
  );

  return () => {
    unsubPublic();
    unsubPrivate();
  };
}

export async function buildSessionFromFirebaseUser(
  fbUser: FirebaseUser,
  requestedRole: PrototypeUserRole,
  fallbackName?: string,
  isDemo = false,
  preserveExistingRoleIfPresent = false
): Promise<PrototypeAuthSession> {
  const email = (fbUser.email ?? `${fbUser.uid}@huluguard.id`).toLowerCase();
  let resolvedRole: PrototypeUserRole = requestedRole;
  let existingRemoteRole: PrototypeUserRole | null = null;
  let resolvedName =
    fallbackName?.trim() || fbUser.displayName?.trim() || deriveNameFromEmail(email, requestedRole);
  let hikerId = `HGR-${deterministicHex6(`PENDAKI:${email}`)}`;
  let postName = 'Pos Basecamp Cibodas';
  let bio = '';
  let city = '';
  let phone = '';
  let emergencyContact = '';
  let notifyDiscrepancy = true;
  let trustScore = isDemo && requestedRole === 'PENDAKI' ? 4.9 : 5.0;
  let verifiedHikesCount = isDemo && requestedRole === 'PENDAKI' ? 12 : 0;
  let plusOneCount = isDemo && requestedRole === 'PENDAKI' ? 3 : 0;
  let reviewViolationCount = 0;

  try {
    const publicSnap = await getDoc(doc(db, 'users', fbUser.uid));
    if (publicSnap.exists()) {
      const data = publicSnap.data();
      if (data.role === 'PENDAKI' || data.role === 'PETUGAS') {
        existingRemoteRole = data.role;
        if (preserveExistingRoleIfPresent) {
          resolvedRole = data.role;
        }
      }
      if (typeof data.displayName === 'string' && data.displayName.trim()) {
        resolvedName = data.displayName.trim();
      }
      if (typeof data.hikerId === 'string' && data.hikerId.trim()) {
        hikerId = data.hikerId.trim();
      }
      if (typeof data.postName === 'string' && data.postName.trim()) {
        postName = data.postName.trim();
      }
      if (typeof data.bio === 'string') bio = data.bio;
      if (typeof data.city === 'string') city = data.city;
      if (typeof data.trustScore === 'number') trustScore = data.trustScore;
      if (typeof data.verifiedHikesCount === 'number') verifiedHikesCount = data.verifiedHikesCount;
      if (typeof data.plusOneCount === 'number') plusOneCount = data.plusOneCount;
      if (typeof data.reviewViolationCount === 'number') {
        reviewViolationCount = data.reviewViolationCount;
      }
    }
    const privSnap = await getDoc(doc(db, 'users', fbUser.uid, 'private', 'info'));
    if (privSnap.exists()) {
      const pData = privSnap.data();
      if (typeof pData.phone === 'string') phone = pData.phone;
      if (typeof pData.emergencyContact === 'string') emergencyContact = pData.emergencyContact;
      if (typeof pData.notifyDiscrepancy === 'boolean') {
        notifyDiscrepancy = pData.notifyDiscrepancy;
      }
    }
  } catch {
    // Offline or first login continues with resolved defaults
  }

  const localMerged = await resolveLocalPrototypeAuth({
    role: resolvedRole,
    email,
    name: resolvedName,
    firebaseUid: fbUser.uid,
    isDemo,
  });

  const candidateSession: PrototypeAuthSession = {
    ...localMerged,
    firebase_uid: fbUser.uid,
    user_id: fbUser.uid,
    role: resolvedRole,
    hiker_id: hikerId ?? localMerged.hiker_id,
    display_name: resolvedName,
    email,
    bio: bio || localMerged.bio,
    city: city || localMerged.city,
    phone: phone || localMerged.phone,
    emergency_contact: emergencyContact || localMerged.emergency_contact,
    post_name: resolvedRole === 'PETUGAS' ? postName || 'Pos Basecamp Cibodas' : postName,
    notify_discrepancy: notifyDiscrepancy,
    trust_score: trustScore,
    verified_hikes_count: verifiedHikesCount,
    plus_one_count: plusOneCount,
    review_violation_count: reviewViolationCount,
    is_demo: isDemo,
  };

  // Attempt cloud sync with requested role; if security rules restrict switching role on a non-admin account,
  // gracefully respect the registered Firestore role so subsequent queries never fail with permission-denied.
  const synced = await syncUserProfileToFirestore(candidateSession);
  const finalSession: PrototypeAuthSession =
    !synced && existingRemoteRole && existingRemoteRole !== resolvedRole
      ? { ...candidateSession, role: existingRemoteRole }
      : candidateSession;

  await savePersistedPrototypeAuth(finalSession);
  return finalSession;
}

export async function loginWithGoogleFirebase(
  role: PrototypeUserRole
): Promise<{ ok: true; session: PrototypeAuthSession } | { ok: false; message: string }> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      ok: false,
      message:
        'Masuk dengan Google memerlukan koneksi internet. Sambungkan internet atau gunakan akses email/demo offline.',
    };
  }
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    const cred = await signInWithPopup(auth, provider);
    const session = await buildSessionFromFirebaseUser(cred.user, role);
    return { ok: true, session };
  } catch (err) {
    const mapped = mapFirebaseAuthErrorMessage(err);
    return { ok: false, message: mapped.message };
  }
}

export async function loginWithEmailFirebase(params: {
  role: PrototypeUserRole;
  email: string;
  password: string;
  name?: string;
  isSignup?: boolean;
  isDemo?: boolean;
}): Promise<{
  ok: boolean;
  session?: PrototypeAuthSession;
  message?: string;
  usedOfflineFallback?: boolean;
}> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanPassword = params.password;

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const offlineSession = await resolveLocalPrototypeAuth({
      role: params.role,
      email: cleanEmail,
      password: cleanPassword,
      name: params.name,
      isDemo: params.isDemo,
      isSignup: params.isSignup,
    });
    return { ok: true, session: offlineSession, usedOfflineFallback: true };
  }

  try {
    const cred = params.isSignup
      ? await createUserWithEmailAndPassword(auth, cleanEmail, cleanPassword)
      : await signInWithEmailAndPassword(auth, cleanEmail, cleanPassword);

    if (params.isSignup && params.name?.trim()) {
      await updateProfile(cred.user, { displayName: params.name.trim() }).catch(() => {});
    }

    const session = await buildSessionFromFirebaseUser(
      cred.user,
      params.role,
      params.name,
      Boolean(params.isDemo)
    );
    return { ok: true, session };
  } catch (err) {
    const mapped = mapFirebaseAuthErrorMessage(err);
    if (params.isDemo || mapped.isProviderDisabled || mapped.code === 'auth/network-request-failed') {
      const demoTemplate = DEMO_PROTOTYPE_ACCOUNTS[params.role];
      const localSession = await resolveLocalPrototypeAuth({
        role: params.role,
        email: cleanEmail || demoTemplate.email,
        password: cleanPassword || demoTemplate.password,
        name: params.name,
        isDemo: params.isDemo,
        isSignup: params.isSignup,
      });
      return {
        ok: true,
        session: localSession,
        usedOfflineFallback: true,
        message: mapped.isProviderDisabled
          ? 'Mode lokal aktif. Untuk sinkronisasi lintas perangkat penuh, gunakan Masuk dengan Google.'
          : undefined,
      };
    }

    return { ok: false, message: mapped.message };
  }
}

// =========================================================================
// Cross-Trail Hike Sessions (Cloud Firestore + Offline Serialization)
// =========================================================================
function serializeSessionForCloud(
  session: GroupVerificationSession,
  ownerUid: string,
  compressedCheckinUrls: string[],
  compressedDescentUrls: string[]
) {
  const payloadObj: GroupVerificationSession = {
    ...session,
    owner_uid: ownerUid,
    checkin_photo_url: compressedCheckinUrls[0] ?? null,
    checkin_photo_urls: compressedCheckinUrls,
    descent_photo_url: compressedDescentUrls[0] ?? null,
    descent_photo_urls: compressedDescentUrls,
    pending_sync: false,
    is_sample: false,
  };
  let payloadJson = JSON.stringify(payloadObj);
  if (payloadJson.length > 600_000) {
    payloadObj.checkin_photo_urls = compressedCheckinUrls.slice(0, 2);
    payloadObj.checkin_photo_url = payloadObj.checkin_photo_urls[0] ?? null;
    payloadObj.descent_photo_urls = compressedDescentUrls.slice(0, 2);
    payloadObj.descent_photo_url = payloadObj.descent_photo_urls[0] ?? null;
    payloadJson = JSON.stringify(payloadObj);
  }
  return payloadJson;
}

export async function syncHikeToFirestore(
  session: GroupVerificationSession,
  fallbackOwnerUid?: string
): Promise<boolean> {
  const ownerUid = session.owner_uid || auth.currentUser?.uid || fallbackOwnerUid;
  if (!ownerUid || !auth.currentUser || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }

  const checkinPhotosRaw =
    session.checkin_photo_urls && session.checkin_photo_urls.length > 0
      ? session.checkin_photo_urls
      : session.checkin_photo_url
      ? [session.checkin_photo_url]
      : [];
  const descentPhotosRaw =
    session.descent_photo_urls && session.descent_photo_urls.length > 0
      ? session.descent_photo_urls
      : session.descent_photo_url
      ? [session.descent_photo_url]
      : [];

  const [compressedCheckin, compressedDescent] = await Promise.all([
    Promise.all(checkinPhotosRaw.slice(0, 4).map((u) => compressDataUrlForCloud(u, 640, 0.6))),
    Promise.all(descentPhotosRaw.slice(0, 4).map((u) => compressDataUrlForCloud(u, 640, 0.6))),
  ]);

  const nowIso = new Date().toISOString();
  const payloadJson = serializeSessionForCloud(
    session,
    ownerUid,
    compressedCheckin,
    compressedDescent
  );

  const path = `hikes/${session.id}`;
  try {
    await setDoc(doc(db, 'hikes', session.id), {
      id: session.id,
      ownerUid,
      hikerId: (session.hiker_id ?? 'HGR-000000').slice(0, 40),
      groupName: session.group_name.slice(0, 120),
      mountainId: (session.mountain_id ?? '').slice(0, 128),
      mountainName: session.mountain_name.slice(0, 120),
      trailName: (session.trail_name ?? '').slice(0, 120),
      entryPost: (session.entry_post ?? `Pos ${session.trail_name || 'Utama'}`).slice(0, 120),
      exitPost: (session.exit_post ?? '').slice(0, 120),
      expeditionStage: session.expedition_stage ?? 'QR_CHECKIN_ISSUED',
      checkinCode: (session.checkin_code ?? '').slice(0, 40),
      descentCode: (session.descent_code ?? '').slice(0, 40),
      aiRecommendedStatus: session.ai_recommended_status,
      finalStatus: session.final_status,
      rangerDecision: session.ranger_decision.slice(0, 80),
      rangerName: session.ranger_name.slice(0, 120),
      rangerNote: (session.ranger_note ?? '').slice(0, 500),
      checkinVerifiedAt: (session.checkin_verified_at ?? '').slice(0, 64),
      clearedAt: (session.cleared_at ?? '').slice(0, 64),
      sessionPayloadJson: payloadJson,
      createdAt: session.created_at || nowIso,
      updatedAt: session.verified_at || nowIso,
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

export function subscribeToHikesFromFirestore(
  role: PrototypeUserRole,
  onSessions: (sessions: GroupVerificationSession[]) => void
): Unsubscribe | null {
  const uid = auth.currentUser?.uid;
  if (!uid) return null;

  const hikesRef = collection(db, 'hikes');
  const q =
    role === 'PETUGAS'
      ? query(hikesRef, orderBy('updatedAt', 'desc'))
      : query(hikesRef, where('ownerUid', '==', uid));

  return onSnapshot(
    q,
    (snapshot) => {
      const parsed: GroupVerificationSession[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (typeof data.sessionPayloadJson === 'string') {
          try {
            const session = JSON.parse(data.sessionPayloadJson) as GroupVerificationSession;
            if (session && typeof session.id === 'string') {
              parsed.push({ ...session, pending_sync: false, is_sample: false });
            }
          } catch {
            // Skip malformed payload
          }
        }
      });
      onSessions(parsed);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'hikes');
    }
  );
}

function statusScoreDelta(status: VerificationStatus): number {
  if (status === 'Plus-One') return 0.15;
  if (status === 'Review') return -0.5;
  return 0.05;
}

/**
 * Updates the hiker's Trust Score document in Firestore after an Officer verifies or edits descent.
 * Handles edit-verification cleanly without double-counting hikes or score deltas.
 */
export async function updateHikerTrustScoreInFirestore(params: {
  ownerUid?: string;
  finalStatus: VerificationStatus;
  previousFinalStatus?: VerificationStatus;
  wasAlreadyCleared?: boolean;
}): Promise<void> {
  if (!params.ownerUid || !auth.currentUser || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return;
  }
  const path = `users/${params.ownerUid}`;
  try {
    const snap = await getDoc(doc(db, 'users', params.ownerUid));
    if (!snap.exists()) return;
    const data = snap.data();
    const prevScore = typeof data.trustScore === 'number' ? data.trustScore : 5.0;
    const prevHikes = typeof data.verifiedHikesCount === 'number' ? data.verifiedHikesCount : 0;
    const prevPlus = typeof data.plusOneCount === 'number' ? data.plusOneCount : 0;
    const prevReview = typeof data.reviewViolationCount === 'number' ? data.reviewViolationCount : 0;

    let nextHikes = prevHikes;
    let nextPlus = prevPlus;
    let nextReview = prevReview;
    let deltaToApply = statusScoreDelta(params.finalStatus);

    if (params.wasAlreadyCleared && params.previousFinalStatus) {
      // Reverse previous verdict counters & delta before applying updated verdict
      if (params.previousFinalStatus === 'Plus-One') nextPlus = Math.max(0, nextPlus - 1);
      if (params.previousFinalStatus === 'Review') nextReview = Math.max(0, nextReview - 1);
      deltaToApply = statusScoreDelta(params.finalStatus) - statusScoreDelta(params.previousFinalStatus);
    } else {
      nextHikes = prevHikes + 1;
    }

    if (params.finalStatus === 'Plus-One') {
      nextPlus += 1;
    } else if (params.finalStatus === 'Review') {
      nextReview += 1;
    }

    const nextScore = Math.max(0.0, Math.min(5.0, Math.round((prevScore + deltaToApply) * 10) / 10));

    await setDoc(
      doc(db, 'users', params.ownerUid),
      {
        trustScore: nextScore,
        verifiedHikesCount: nextHikes,
        plusOneCount: nextPlus,
        reviewViolationCount: nextReview,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================================
// Community Posts & Stewards Leaderboard (Firestore + Offline Fallback)
// =========================================================================
export async function syncCommunityPostToFirestore(post: CommunityPost): Promise<boolean> {
  if (!auth.currentUser || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }
  const compactPhoto = post.photo_url
    ? await compressDataUrlForCloud(post.photo_url, 720, 0.65)
    : '';
  const path = `community_posts/${post.id}`;
  try {
    await setDoc(doc(db, 'community_posts', post.id), {
      id: post.id,
      authorUid: auth.currentUser.uid,
      authorName: post.author_name.slice(0, 120),
      authorRole: post.author_role,
      authorHikerId: (post.author_hiker_id ?? '').slice(0, 40),
      authorTrustScore: Math.max(0, Math.min(5, Number(post.author_trust_score ?? 5.0))),
      kind: post.kind,
      tag: post.tag,
      mountainName: post.mountain_name.slice(0, 120),
      trailName: (post.trail_name ?? '').slice(0, 120),
      content: post.content.slice(0, 1500),
      photoUrl: compactPhoto.slice(0, 340000),
      supporterUids: post.supporter_uids.slice(0, 500),
      pinned: Boolean(post.pinned),
      createdAt: post.created_at,
      updatedAt: post.updated_at,
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return false;
  }
}

export async function toggleCommunityPostSupportInFirestore(
  post: CommunityPost,
  supporterUid: string
): Promise<boolean> {
  if (!auth.currentUser || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return false;
  }
  const alreadySupported = post.supporter_uids.includes(supporterUid);
  const nextSupporters = alreadySupported
    ? post.supporter_uids.filter((u) => u !== supporterUid)
    : [...post.supporter_uids, supporterUid].slice(0, 500);

  const path = `community_posts/${post.id}`;
  try {
    await setDoc(
      doc(db, 'community_posts', post.id),
      {
        supporterUids: nextSupporters,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    return false;
  }
}

export function subscribeToCommunityPostsFromFirestore(
  onPosts: (posts: CommunityPost[]) => void
): Unsubscribe | null {
  if (!auth.currentUser) return null;
  const q = query(collection(db, 'community_posts'), orderBy('createdAt', 'desc'));
  return onSnapshot(
    q,
    (snapshot) => {
      const items: CommunityPost[] = [];
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        items.push({
          id: String(d.id ?? docSnap.id),
          author_uid: String(d.authorUid ?? ''),
          author_name: String(d.authorName ?? 'Pendaki HuluGuard'),
          author_role: d.authorRole === 'PETUGAS' ? 'PETUGAS' : 'PENDAKI',
          author_hiker_id: typeof d.authorHikerId === 'string' && d.authorHikerId ? d.authorHikerId : undefined,
          author_trust_score: typeof d.authorTrustScore === 'number' ? d.authorTrustScore : 5.0,
          kind: d.kind === 'announcement' ? 'announcement' : 'post',
          tag:
            d.tag === 'Info Jalur' ||
            d.tag === 'Aksi Bersih Gunung' ||
            d.tag === 'Tips Zero-Waste' ||
            d.tag === 'Pengumuman Basecamp'
              ? d.tag
              : 'Info Jalur',
          mountain_name: String(d.mountainName ?? 'Indonesia'),
          trail_name: typeof d.trailName === 'string' && d.trailName ? d.trailName : undefined,
          content: String(d.content ?? ''),
          photo_url: typeof d.photoUrl === 'string' && d.photoUrl ? d.photoUrl : undefined,
          supporter_uids: Array.isArray(d.supporterUids)
            ? d.supporterUids.filter((u): u is string => typeof u === 'string')
            : [],
          pinned: Boolean(d.pinned),
          pending_sync: false,
          created_at: String(d.createdAt ?? new Date().toISOString()),
          updated_at: String(d.updatedAt ?? new Date().toISOString()),
        });
      });
      onPosts(items);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'community_posts');
    }
  );
}

export async function loadStewardsLeaderboardFromFirestore(): Promise<StewardLeaderboardEntry[]> {
  if (!auth.currentUser || (typeof navigator !== 'undefined' && !navigator.onLine)) {
    return SAMPLE_STEWARDS_LEADERBOARD;
  }
  try {
    const snap = await getDocs(
      query(collection(db, 'users'), where('role', '==', 'PENDAKI'))
    );
    const liveEntries: StewardLeaderboardEntry[] = [];
    snap.forEach((docSnap) => {
      const d = docSnap.data();
      liveEntries.push({
        uid: String(d.uid ?? docSnap.id),
        hiker_id: String(d.hikerId ?? 'HGR-000000'),
        display_name: String(d.displayName ?? 'Pendaki HuluGuard'),
        city: typeof d.city === 'string' && d.city ? d.city : 'Indonesia',
        trust_score: typeof d.trustScore === 'number' ? d.trustScore : 5.0,
        plus_one_count: typeof d.plusOneCount === 'number' ? d.plusOneCount : 0,
        verified_hikes_count: typeof d.verifiedHikesCount === 'number' ? d.verifiedHikesCount : 0,
      });
    });

    const byKey = new Map<string, StewardLeaderboardEntry>();
    for (const sample of SAMPLE_STEWARDS_LEADERBOARD) {
      byKey.set(sample.hiker_id, sample);
    }
    for (const live of liveEntries) {
      byKey.set(live.hiker_id || live.uid, live);
    }
    return Array.from(byKey.values()).sort((a, b) => {
      if (b.plus_one_count !== a.plus_one_count) return b.plus_one_count - a.plus_one_count;
      if (b.trust_score !== a.trust_score) return b.trust_score - a.trust_score;
      return b.verified_hikes_count - a.verified_hikes_count;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
    return SAMPLE_STEWARDS_LEADERBOARD;
  }
}
