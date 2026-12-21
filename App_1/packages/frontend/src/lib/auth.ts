import { useCallback, useEffect, useState } from 'react';

import {
  ensureSignedInWithFabric,
  initEmbeddedAuth,
  signInWithBrokeredToken,
  type FabricAuthOptions,
} from '@microsoft/rayfin-auth-provider-fabric';
import { fetchRayfinLocalSessionToken } from '@microsoft/rayfin-local-dev';

import { getFabricTarget, getRayfinClient, type AppClient } from './rayfin-client';

export type AuthStatus = 'checking' | 'signedOut' | 'signingIn' | 'signedIn';

export const SIGN_IN_ERROR = 'サインインできませんでした。もう一度お試しください。';

function signedIn(client: AppClient): boolean {
  const s = client.auth.getSession();
  return Boolean(s?.user) && !s?.isAnonymous;
}

function fabricOptions(): FabricAuthOptions {
  const t = getFabricTarget();
  return {
    workspaceId: t?.workspaceId ?? '',
    projectId: t?.projectId ?? '',
    fabricPortalUrl: t?.fabricPortalUrl ?? 'https://app.fabric.microsoft.com',
    returnOrigin: window.location.origin,
  };
}

/**
 * サインインの状態（specs/009）。ページを開いたときは、Fabric の中に埋め込まれていればそのまま、
 * 手元の dev サーバー（autoLogin）なら手元の資格情報で、サインインを試す。どちらでもなければ、保存されたセッションを使う。
 * signIn はボタンを押したときだけ呼ぶ（Fabric のポータルを新しいタブで開くため）。
 */
export function useAuth(): { status: AuthStatus; error: string; signIn: () => void } {
  const [status, setStatus] = useState<AuthStatus>('checking');
  const [error, setError] = useState('');

  useEffect(() => {
    let live = true;
    let off: (() => void) | undefined;
    (async () => {
      const client = await getRayfinClient();
      await initEmbeddedAuth(client.auth, fabricOptions());
      if (!signedIn(client)) {
        const local = await fetchRayfinLocalSessionToken().catch(() => undefined);
        if (local) await signInWithBrokeredToken(client.auth, local).catch(() => undefined);
      }
      if (!live) return;
      setStatus(signedIn(client) ? 'signedIn' : 'signedOut');
      off = client.auth.onSessionChange(() => live && setStatus(signedIn(client) ? 'signedIn' : 'signedOut'));
    })().catch(() => live && setStatus('signedOut'));
    return () => {
      live = false;
      off?.();
    };
  }, []);

  const signIn = useCallback(() => {
    setError('');
    setStatus('signingIn');
    getRayfinClient()
      .then((client) => ensureSignedInWithFabric(client.auth, fabricOptions()).then(() => setStatus(signedIn(client) ? 'signedIn' : 'signedOut')))
      .catch(() => {
        setError(SIGN_IN_ERROR);
        setStatus('signedOut');
      });
  }, []);

  return { status, error, signIn };
}
