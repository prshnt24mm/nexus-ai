import { initializeApp, getApps, getApp, type FirebaseApp } from "firebase/app";
import { getAuth, GoogleAuthProvider, connectAuthEmulator, type Auth } from "firebase/auth";
import {
  getFirestore,
  doc,
  getDocFromServer,
  connectFirestoreEmulator,
  type Firestore,
} from "firebase/firestore";

interface FirebaseAppletConfig {
  apiKey?: string;
  authDomain?: string;
  projectId?: string;
  messagingSenderId?: string;
  appId?: string;
  firestoreDatabaseId?: string;
}

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function resolveFirebaseConfig() {
  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;

  // Firebase is enabled only by explicit Vite environment configuration.
  if (envApiKey && envProjectId && envApiKey !== "YOUR_FIREBASE_WEB_API_KEY") {
    return {
      apiKey: envApiKey,
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`,
      projectId: envProjectId,
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "",
      appId: import.meta.env.VITE_FIREBASE_APP_ID || "",
      firestoreDatabaseId: import.meta.env.VITE_FIREBASE_DATABASE_ID || "(default)",
    };
  }

  return null;
}

export const firebaseConfig = resolveFirebaseConfig();
const optionalConfig = firebaseConfig;

export const isFirebaseConfigured = Boolean(
  optionalConfig?.apiKey &&
    optionalConfig.apiKey !== "UNCONFIGURED_FIREBASE_API_KEY" &&
    optionalConfig.projectId &&
    optionalConfig.projectId !== "unconfigured-project"
);

export const firebaseApp: FirebaseApp | null =
  isFirebaseConfigured && optionalConfig
    ? getApps().length
      ? getApp()
      : initializeApp({
          apiKey: optionalConfig.apiKey,
          authDomain: optionalConfig.authDomain,
          projectId: optionalConfig.projectId,
          messagingSenderId: optionalConfig.messagingSenderId,
          appId: optionalConfig.appId,
        })
    : null;

export const db: Firestore =
  firebaseApp && optionalConfig
    ? optionalConfig.firestoreDatabaseId &&
      optionalConfig.firestoreDatabaseId !== "(default)"
      ? getFirestore(firebaseApp, optionalConfig.firestoreDatabaseId)
      : getFirestore(firebaseApp)
    : (null as unknown as Firestore);

export const auth: Auth | null = firebaseApp ? getAuth(firebaseApp) : null;
export const googleProvider: GoogleAuthProvider | null =
  firebaseApp ? new GoogleAuthProvider() : null;
googleProvider?.setCustomParameters({ prompt: "select_account" });

if (firebaseApp && auth && db && import.meta.env.VITE_USE_FIREBASE_EMULATORS === "true") {
  try {
    connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
  } catch {
    // Already connected during reload
  }
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid,
      email: auth?.currentUser?.email,
      emailVerified: auth?.currentUser?.emailVerified,
      isAnonymous: auth?.currentUser?.isAnonymous,
      tenantId: auth?.currentUser?.tenantId,
      providerInfo:
        auth?.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error:", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let connectionChecked = false;
export async function testConnection(): Promise<void> {
  if (connectionChecked || !isFirebaseConfigured || !db) return;
  connectionChecked = true;
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Firestore client appears offline. Verify your VITE_FIREBASE_* variables.");
    }
  }
}

void testConnection();
