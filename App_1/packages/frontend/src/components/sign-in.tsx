import type { AuthStatus } from '@/lib/auth';

/** サインインの前に出す欄（specs/009 screen-plan §2）。地図とデータは、サインインのあとに読む。 */
export function SignIn({ status, error, onSignIn }: { status: AuthStatus; error: string; onSignIn: () => void }) {
  return (
    <section aria-label="サインイン" className="mt-4 rounded border border-border p-4 text-sm">
      {status === 'checking' ? (
        <p role="status">サインインの状態を確かめています…</p>
      ) : (
        <>
          <p>このアプリは、サインインした人だけが使えます。</p>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              className="press rounded border border-border px-3 py-1 text-sm font-medium hover:bg-hover disabled:opacity-50"
              onClick={onSignIn}
              disabled={status === 'signingIn'}
            >
              サインイン
            </button>
            <span className="text-xs text-muted-foreground">（Fabric のアカウント）</span>
          </div>
          {error && (
            <p role="alert" className="mt-2 text-red-700">
              {error}
            </p>
          )}
        </>
      )}
    </section>
  );
}
