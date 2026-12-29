import { AlertCircle, ExternalLink, LogIn, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getStandaloneUrl } from '../firebase';

export function AuthBanner() {
  const { user, authReady, authNotice, errorBanner, handleSignIn, clearAuthNotice, clearErrorBanner } = useApp();
  const standaloneUrl = getStandaloneUrl();

  return (
    <>
      {authReady && !user && (
        <div className="banner banner-signin" role="status" id="signed-out-banner">
          <div className="banner-content">
            <LogIn size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <div className="banner-signin-body">
              <div className="banner-signin-title">You&apos;re signed out</div>
              <div className="banner-signin-sub">
                Sign in with Google to view your saved logs and sync with Muse.
              </div>
            </div>
          </div>
          <button
            type="button"
            id="banner-signin-btn"
            className="btn btn-primary btn-sm banner-signin-btn"
            onClick={handleSignIn}
          >
            Sign in with Google
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="banner banner-error" role="alert" id="error-banner">
          <div className="banner-content">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>{errorBanner}</div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={clearErrorBanner}
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {authNotice && (
        <div className="banner banner-info" role="alert" id="auth-notice-banner">
          <div className="banner-content">
            <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            <div>
              <div>{authNotice.message}</div>
              {authNotice.needsExternalBrowser && (
                <div className="banner-actions">
                  <a
                    href={standaloneUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="banner-link"
                    id="open-in-browser-signin"
                  >
                    Open in Browser to Sign In
                    <ExternalLink size={14} />
                  </a>
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={clearAuthNotice}
            aria-label="Dismiss sign-in message"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </>
  );
}
