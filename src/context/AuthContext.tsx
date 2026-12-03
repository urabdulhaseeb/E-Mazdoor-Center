import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, onSnapshot, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { normalizeContractorProfileDoc, normalizeWorkerProfileDoc } from '../lib/firestoreData.ts';
import { normalizeCityValue, type ProvinceId } from '../../shared/cities.ts';
import { buildSyntheticEmail, normalizePakistanPhone, padWorkerPin } from '../../shared/taxonomy.ts';
import type {
  AppLanguage,
  ContractorProfileDoc,
  CustomCityInfo,
  UserDoc,
  WorkerProfileDoc,
} from '../../shared/types.ts';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  userDoc: UserDoc | null;
  workerProfile: WorkerProfileDoc | null;
  contractorProfile: ContractorProfileDoc | null;
  loading: boolean;
  language: AppLanguage;
  setLanguage: (lang: AppLanguage) => void;
  signUpWorker: (params: { name: string; phone: string; pin: string }) => Promise<void>;
  loginWorker: (params: { phone: string; pin: string }) => Promise<void>;
  signUpContractor: (params: {
    name: string;
    phone: string;
    businessName: string;
    city: string;
    cityId?: string;
    province?: ProvinceId;
    customCity?: CustomCityInfo | null;
    password: string;
  }) => Promise<void>;
  loginContractor: (params: { phone: string; password: string }) => Promise<void>;
  continueWithGoogle: (params: {
    role: 'worker' | 'contractor';
    name?: string;
    phone?: string;
    businessName?: string;
    city?: string;
    cityId?: string;
    province?: ProvinceId;
    customCity?: CustomCityInfo | null;
  }) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function translateAuthError(error: unknown, lang: AppLanguage, role: 'worker' | 'contractor'): string {
  const code = (error as { code?: string })?.code || '';
  if (code === 'auth/email-already-in-use') {
    return lang === 'ur'
      ? 'یہ موبائل نمبر پہلے سے رجسٹرڈ ہے۔ براہ کرم لاگ ان کریں۔'
      : 'This phone number is already registered. Please log in.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return role === 'worker'
      ? lang === 'ur'
        ? 'موبائل نمبر یا پن (PIN) غلط ہے۔ براہ کرم دوبارہ چیک کریں۔'
        : 'Wrong phone number or PIN. Please try again.'
      : lang === 'ur'
        ? 'موبائل نمبر یا پاس ورڈ غلط ہے۔ براہ کرم دوبارہ چیک کریں۔'
        : 'Wrong phone number or password. Please try again.';
  }
  if (code === 'auth/network-request-failed') {
    return lang === 'ur'
      ? 'انٹرنیٹ کنکشن موجود نہیں۔ براہ کرم نیٹ چیک کریں۔'
      : 'No internet connection. Please check your network.';
  }
  if (code === 'auth/operation-not-allowed') {
    return lang === 'ur'
      ? 'موبائل نمبر + پن/پاس ورڈ کے لیے Firebase Console میں Email/Password آن کریں، یا نیچے "Google سے جاری رکھیں" بٹن استعمال کریں۔'
      : 'Phone + PIN/Password requires enabling Email/Password in Firebase Console (Authentication > Sign-in method > Email/Password). You can also tap "Continue with Google" below right now.';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return lang === 'ur'
      ? 'Google لاگ ان ونڈو بند ہو گئی۔ براہ کرم دوبارہ کوشش کریں۔'
      : 'Google sign-in popup was closed. Please try again.';
  }
  if (code === 'auth/popup-blocked') {
    return lang === 'ur'
      ? 'براؤزر نے پاپ اپ بلاک کر دیا ہے۔ براہ کرم پاپ اپ کی اجازت دیں اور دوبارہ کوشش کریں۔'
      : 'Browser blocked the sign-in popup. Please allow popups and try again.';
  }
  if (code === 'auth/too-many-requests') {
    return lang === 'ur'
      ? 'بہت زیادہ غلط کوششیں۔ چند منٹ بعد کوشش کریں۔'
      : 'Too many failed attempts. Please wait a few minutes.';
  }
  return error instanceof Error ? error.message : 'Authentication error';
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [userDoc, setUserDoc] = useState<UserDoc | null>(null);
  const [workerProfile, setWorkerProfile] = useState<WorkerProfileDoc | null>(null);
  const [contractorProfile, setContractorProfile] = useState<ContractorProfileDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [language, setLanguageState] = useState<AppLanguage>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('emazdoor_lang');
      if (saved === 'en' || saved === 'ur') return saved;
    }
    return 'ur';
  });

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ur' ? 'rtl' : 'ltr';
    try {
      localStorage.setItem('emazdoor_lang', language);
    } catch {
      // ignore
    }
  }, [language]);

  const setLanguage = useCallback(
    (lang: AppLanguage) => {
      setLanguageState(lang);
      if (auth.currentUser && userDoc) {
        updateDoc(doc(db, 'users', auth.currentUser.uid), { language: lang }).catch(() => {
          // non-blocking preference sync
        });
      }
    },
    [userDoc]
  );

  useEffect(() => {
    let unsubUser: (() => void) | null = null;
    let unsubWorker: (() => void) | null = null;
    let unsubContractor: (() => void) | null = null;

    const cleanupListeners = () => {
      unsubUser?.();
      unsubWorker?.();
      unsubContractor?.();
      unsubUser = null;
      unsubWorker = null;
      unsubContractor = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (fbUser) => {
      cleanupListeners();
      setFirebaseUser(fbUser);

      if (!fbUser) {
        setUserDoc(null);
        setWorkerProfile(null);
        setContractorProfile(null);
        setLoading(false);
        return;
      }

      unsubUser = onSnapshot(
        doc(db, 'users', fbUser.uid),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data() as UserDoc;
            setUserDoc(data);
            if (data.language === 'ur' || data.language === 'en') {
              setLanguageState(data.language);
            }

            if (data.role === 'worker' && !unsubWorker) {
              unsubWorker = onSnapshot(
                doc(db, 'workerProfiles', fbUser.uid),
                (wSnap) => {
                  setWorkerProfile(
                    wSnap.exists() ? normalizeWorkerProfileDoc(wSnap.data() as WorkerProfileDoc) : null
                  );
                },
                (err) => handleFirestoreError(err, OperationType.GET, `workerProfiles/${fbUser.uid}`)
              );
            } else if (data.role === 'contractor' && !unsubContractor) {
              unsubContractor = onSnapshot(
                doc(db, 'contractorProfiles', fbUser.uid),
                (cSnap) => {
                  setContractorProfile(
                    cSnap.exists() ? normalizeContractorProfileDoc(cSnap.data() as ContractorProfileDoc) : null
                  );
                },
                (err) => handleFirestoreError(err, OperationType.GET, `contractorProfiles/${fbUser.uid}`)
              );
            }
          } else {
            setUserDoc(null);
          }
          setLoading(false);
        },
        (err) => {
          setLoading(false);
          handleFirestoreError(err, OperationType.GET, `users/${fbUser.uid}`);
        }
      );
    });

    return () => {
      cleanupListeners();
      unsubAuth();
    };
  }, []);

  const signUpWorker = useCallback(
    async ({ name, phone, pin }: { name: string; phone: string; pin: string }) => {
      const normalizedPhone = normalizePakistanPhone(phone);
      if (!normalizedPhone) {
        throw new Error(
          language === 'ur'
            ? 'درست پاکستانی موبائل نمبر لکھیں (مثلاً 03001234567)۔'
            : 'Please enter a valid Pakistani phone number (e.g. 03001234567).'
        );
      }
      if (!/^\d{4,6}$/.test(pin.trim())) {
        throw new Error(
          language === 'ur' ? 'پن 4 سے 6 ہندسوں کا ہونا چاہیے۔' : 'PIN must be 4 to 6 digits.'
        );
      }
      const cleanName = name.trim().slice(0, 100);
      if (cleanName.length < 2) {
        throw new Error(language === 'ur' ? 'براہ کرم پورا نام لکھیں۔' : 'Please enter your full name.');
      }

      const syntheticEmail = buildSyntheticEmail(normalizedPhone, 'worker');
      const paddedPass = padWorkerPin(pin);

      try {
        const cred = await createUserWithEmailAndPassword(auth, syntheticEmail, paddedPass);
        const uid = cred.user.uid;
        await setDoc(doc(db, 'users', uid), {
          uid,
          role: 'worker',
          name: cleanName,
          phone: normalizedPhone,
          language,
          flagged: false,
          createdAt: serverTimestamp(),
        });
      } catch (error) {
        throw new Error(translateAuthError(error, language, 'worker'));
      }
    },
    [language]
  );

  const loginWorker = useCallback(
    async ({ phone, pin }: { phone: string; pin: string }) => {
      const normalizedPhone = normalizePakistanPhone(phone);
      if (!normalizedPhone) {
        throw new Error(
          language === 'ur' ? 'درست موبائل نمبر لکھیں۔' : 'Please enter a valid phone number.'
        );
      }
      const syntheticEmail = buildSyntheticEmail(normalizedPhone, 'worker');
      const paddedPass = padWorkerPin(pin);

      try {
        const cred = await signInWithEmailAndPassword(auth, syntheticEmail, paddedPass);
        const snap = await getDoc(doc(db, 'users', cred.user.uid));
        if (snap.exists() && (snap.data() as UserDoc).role !== 'worker') {
          await signOut(auth);
          throw new Error(
            language === 'ur'
              ? 'یہ اکاؤنٹ مزدور کا نہیں ہے۔ براہ کرم ٹھیکیدار لاگ ان استعمال کریں۔'
              : 'This account is not a worker account. Please use contractor login.'
          );
        }
      } catch (error) {
        if (error instanceof Error && (error.message.includes('مزدور') || error.message.includes('worker account'))) {
          throw error;
        }
        throw new Error(translateAuthError(error, language, 'worker'));
      }
    },
    [language]
  );

  const signUpContractor = useCallback(
    async ({
      name,
      phone,
      businessName,
      city,
      province,
      customCity,
      password,
    }: {
      name: string;
      phone: string;
      businessName: string;
      city: string;
      cityId?: string;
      province?: ProvinceId;
      customCity?: CustomCityInfo | null;
      password: string;
    }) => {
      const normalizedPhone = normalizePakistanPhone(phone);
      if (!normalizedPhone) {
        throw new Error(
          language === 'ur'
            ? 'درست پاکستانی موبائل نمبر لکھیں (مثلاً 03001234567)۔'
            : 'Please enter a valid Pakistani phone number (e.g. 03001234567).'
        );
      }
      if (password.length < 8) {
        throw new Error(
          language === 'ur'
            ? 'پاس ورڈ کم از کم 8 حروف کا ہونا چاہیے۔'
            : 'Password must be at least 8 characters.'
        );
      }
      const cleanName = name.trim().slice(0, 100);
      if (cleanName.length < 2) {
        throw new Error(language === 'ur' ? 'براہ کرم پورا نام لکھیں۔' : 'Please enter your full name.');
      }

      const cityInfo = normalizeCityValue(city, province, customCity);
      const syntheticEmail = buildSyntheticEmail(normalizedPhone, 'contractor');
      try {
        const cred = await createUserWithEmailAndPassword(auth, syntheticEmail, password);
        const uid = cred.user.uid;
        const nowTs = serverTimestamp();
        await setDoc(doc(db, 'users', uid), {
          uid,
          role: 'contractor',
          name: cleanName,
          phone: normalizedPhone,
          language,
          flagged: false,
          createdAt: nowTs,
        });
        await setDoc(doc(db, 'contractorProfiles', uid), {
          uid,
          displayName: cleanName,
          businessName: businessName.trim().slice(0, 120),
          city: cityInfo.city,
          cityId: cityInfo.cityId,
          province: cityInfo.province,
          customCity: cityInfo.customCity || null,
          customSkills: [],
          address: '',
          localityHint: '',
          showFullAddress: false,
          avgRating: 0,
          ratingCount: 0,
          jobsPosted: 0,
          jobsCompleted: 0,
          flagged: false,
          updatedAt: nowTs,
        });
      } catch (error) {
        throw new Error(translateAuthError(error, language, 'contractor'));
      }
    },
    [language]
  );

  const loginContractor = useCallback(
    async ({ phone, password }: { phone: string; password: string }) => {
      const normalizedPhone = normalizePakistanPhone(phone);
      if (!normalizedPhone) {
        throw new Error(
          language === 'ur' ? 'درست موبائل نمبر لکھیں۔' : 'Please enter a valid phone number.'
        );
      }
      const syntheticEmail = buildSyntheticEmail(normalizedPhone, 'contractor');
      try {
        const cred = await signInWithEmailAndPassword(auth, syntheticEmail, password);
        const snap = await getDoc(doc(db, 'users', cred.user.uid));
        if (snap.exists() && (snap.data() as UserDoc).role !== 'contractor') {
          await signOut(auth);
          throw new Error(
            language === 'ur'
              ? 'یہ اکاؤنٹ ٹھیکیدار کا نہیں ہے۔ براہ کرم مزدور لاگ ان استعمال کریں۔'
              : 'This account is not a contractor account. Please use worker login.'
          );
        }
      } catch (error) {
        if (error instanceof Error && (error.message.includes('ٹھیکیدار') || error.message.includes('contractor account'))) {
          throw error;
        }
        throw new Error(translateAuthError(error, language, 'contractor'));
      }
    },
    [language]
  );

  const continueWithGoogle = useCallback(
    async ({
      role,
      name,
      phone,
      businessName,
      city,
      province,
      customCity,
    }: {
      role: 'worker' | 'contractor';
      name?: string;
      phone?: string;
      businessName?: string;
      city?: string;
      cityId?: string;
      province?: ProvinceId;
      customCity?: CustomCityInfo | null;
    }) => {
      try {
        const cred = await signInWithPopup(auth, googleProvider);
        const uid = cred.user.uid;
        const userRef = doc(db, 'users', uid);
        const snap = await getDoc(userRef);
        const cityInfo = normalizeCityValue(city || 'Karachi', province, customCity);

        if (snap.exists()) {
          const existing = snap.data() as UserDoc;
          if (existing.role !== role) {
            await signOut(auth);
            throw new Error(
              existing.role === 'worker'
                ? language === 'ur'
                  ? 'یہ Google اکاؤنٹ مزدور کے طور پر رجسٹرڈ ہے۔ براہ کرم مزدور لاگ ان استعمال کریں۔'
                  : 'This Google account is registered as a Worker. Please sign in from the Worker screen.'
                : language === 'ur'
                  ? 'یہ Google اکاؤنٹ ٹھیکیدار کے طور پر رجسٹرڈ ہے۔ براہ کرم ٹھیکیدار لاگ ان استعمال کریں۔'
                  : 'This Google account is registered as a Contractor. Please sign in from the Contractor screen.'
            );
          }
          if (role === 'contractor') {
            const cSnap = await getDoc(doc(db, 'contractorProfiles', uid));
            if (!cSnap.exists()) {
              await setDoc(doc(db, 'contractorProfiles', uid), {
                uid,
                displayName: existing.name.slice(0, 100),
                businessName: (businessName || '').trim().slice(0, 120),
                city: cityInfo.city,
                cityId: cityInfo.cityId,
                province: cityInfo.province,
                customCity: cityInfo.customCity || null,
                customSkills: [],
                address: '',
                localityHint: '',
                showFullAddress: false,
                avgRating: 0,
                ratingCount: 0,
                jobsPosted: 0,
                jobsCompleted: 0,
                flagged: false,
                updatedAt: serverTimestamp(),
              });
            }
          }
          return;
        }

        const cleanName = (
          (name || '').trim() ||
          (cred.user.displayName || '').trim() ||
          (role === 'worker' ? 'Mazdoor' : 'Contractor')
        ).slice(0, 100);
        const normalizedPhone = normalizePakistanPhone(phone || '') || '+923000000000';
        const nowTs = serverTimestamp();

        await setDoc(userRef, {
          uid,
          role,
          name: cleanName,
          phone: normalizedPhone,
          language,
          flagged: false,
          createdAt: nowTs,
        });

        if (role === 'contractor') {
          await setDoc(doc(db, 'contractorProfiles', uid), {
            uid,
            displayName: cleanName,
            businessName: (businessName || '').trim().slice(0, 120),
            city: cityInfo.city,
            cityId: cityInfo.cityId,
            province: cityInfo.province,
            customCity: cityInfo.customCity || null,
            customSkills: [],
            address: '',
            localityHint: '',
            showFullAddress: false,
            avgRating: 0,
            ratingCount: 0,
            jobsPosted: 0,
            jobsCompleted: 0,
            flagged: false,
            updatedAt: nowTs,
          });
        }
      } catch (error) {
        if (
          error instanceof Error &&
          (error.message.includes('registered as a') || error.message.includes('رجسٹرڈ ہے'))
        ) {
          throw error;
        }
        throw new Error(translateAuthError(error, language, role));
      }
    },
    [language]
  );

  const logout = useCallback(async () => {
    await signOut(auth);
    setUserDoc(null);
    setWorkerProfile(null);
    setContractorProfile(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        userDoc,
        workerProfile,
        contractorProfile,
        loading,
        language,
        setLanguage,
        signUpWorker,
        loginWorker,
        signUpContractor,
        loginContractor,
        continueWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
