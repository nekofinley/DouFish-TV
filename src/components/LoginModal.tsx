import { KeyRound, Loader2, QrCode, RefreshCw, Smartphone, X } from 'lucide-react';
import QRCode from 'qrcode';
import { type FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { createAuthQr, loginWithCookie, pollAuthQr } from '../api/client';
import type { AuthUser, QrPollResponse } from '../types/douyu';

interface LoginModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (user: AuthUser) => void;
}

type LoginTab = 'qr' | 'cookie';

export function LoginModal({ open, onClose, onSuccess }: LoginModalProps) {
  const [tab, setTab] = useState<LoginTab>('qr');

  // QR state
  const [qrCode, setQrCode] = useState('');
  const [qrImageUrl, setQrImageUrl] = useState('');
  const [qrStatus, setQrStatus] = useState<QrPollResponse['status'] | 'loading'>('loading');
  const [qrMessage, setQrMessage] = useState('');

  // Cookie state
  const [cookieInput, setCookieInput] = useState('');
  const [cookieSubmitting, setCookieSubmitting] = useState(false);
  const [cookieError, setCookieError] = useState('');

  const pollTimerRef = useRef<number | null>(null);
  const onSuccessRef = useRef(onSuccess);
  onSuccessRef.current = onSuccess;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadQr = useCallback(async () => {
    stopPolling();
    setQrCode('');
    setQrImageUrl('');
    setQrStatus('loading');
    setQrMessage('');

    try {
      const data = await createAuthQr();
      const dataUrl = await QRCode.toDataURL(data.url, {
        width: 196,
        margin: 2,
        color: {
          dark: '#0f0f0f',
          light: '#ffffff',
        },
      });
      setQrCode(data.code);
      setQrImageUrl(dataUrl);
      setQrStatus('waiting');
    } catch (err) {
      setQrStatus('error');
      setQrMessage((err as Error).message || '生成二维码失败');
    }
  }, [stopPolling]);

  useEffect(() => {
    if (!open) {
      stopPolling();
      return;
    }
    if (tab === 'qr') {
      loadQr();
    } else {
      stopPolling();
    }
    return () => {
      stopPolling();
    };
  }, [open, tab, loadQr, stopPolling]);

  // Continuously poll QR scan state every 1.5s until confirmed, expired, or error
  useEffect(() => {
    if (!open || tab !== 'qr' || !qrCode) return;

    let cancelled = false;
    let consecutiveFailures = 0;

    const scheduleNext = () => {
      if (cancelled) return;
      pollTimerRef.current = window.setTimeout(pollLoop, 1500);
    };

    const pollLoop = async () => {
      if (cancelled) return;
      try {
        const res = await pollAuthQr(qrCode);
        if (cancelled) return;
        consecutiveFailures = 0;

        setQrStatus(res.status);
        setQrMessage(res.message || '');

        if (res.status === 'confirmed' && res.user) {
          stopPolling();
          onSuccessRef.current(res.user);
          onCloseRef.current();
          return;
        }

        if (res.status === 'waiting' || res.status === 'scanned') {
          scheduleNext();
        } else {
          stopPolling();
        }
      } catch (err) {
        if (cancelled) return;
        consecutiveFailures += 1;
        if (consecutiveFailures <= 3) {
          scheduleNext();
          return;
        }
        setQrStatus('error');
        setQrMessage((err as Error).message || '轮询扫码状态失败');
        stopPolling();
      }
    };

    scheduleNext();

    return () => {
      cancelled = true;
      stopPolling();
    };
  }, [open, tab, qrCode, stopPolling]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!open) return null;

  const handleCookieSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = cookieInput.trim();
    if (!trimmed) {
      setCookieError('请先粘贴 douyu.com Cookie');
      return;
    }
    setCookieSubmitting(true);
    setCookieError('');
    try {
      const status = await loginWithCookie(trimmed);
      if (status.loggedIn && status.user) {
        setCookieInput('');
        onSuccess(status.user);
        onClose();
      } else {
        setCookieError('未能识别登录状态，请检查 Cookie 是否完整');
      }
    } catch (err) {
      setCookieError((err as Error).message || 'Cookie 校验失败');
    } finally {
      setCookieSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="login-modal-title"
      onClick={onClose}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h2 id="login-modal-title" className="modal-title">
              登录斗鱼账号
            </h2>
            <p className="modal-subtitle">
              登录后可解锁原画 / 蓝光 8M 高码率画质，并支持同步账号关注列表
            </p>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="关闭登录弹窗"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'qr'}
            className={`modal-tab ${tab === 'qr' ? 'active' : ''}`}
            onClick={() => setTab('qr')}
          >
            <QrCode size={15} />
            扫码登录
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'cookie'}
            className={`modal-tab ${tab === 'cookie' ? 'active' : ''}`}
            onClick={() => setTab('cookie')}
          >
            <KeyRound size={15} />
            Cookie 导入
          </button>
        </div>

        {tab === 'qr' ? (
          <div className="qr-login-body">
            <div className="qr-frame">
              {qrStatus === 'loading' && (
                <div className="qr-placeholder">
                  <Loader2 size={28} className="spin" style={{ color: 'var(--accent-live)' }} />
                  <span>正在生成二维码…</span>
                </div>
              )}

              {qrImageUrl && qrStatus !== 'loading' && (
                <>
                  <img
                    src={qrImageUrl}
                    alt="斗鱼 App 扫码登录二维码"
                    className={`qr-image ${
                      qrStatus === 'expired' || qrStatus === 'error' ? 'dimmed' : ''
                    }`}
                  />
                  {qrStatus === 'scanned' && (
                    <div className="qr-overlay">
                      <Smartphone size={26} color="var(--status-online)" />
                      <span>已扫码，请在手机端确认</span>
                    </div>
                  )}
                  {(qrStatus === 'expired' || qrStatus === 'error') && (
                    <div className="qr-overlay">
                      <span>{qrStatus === 'expired' ? '二维码已过期' : '获取状态失败'}</span>
                      <button type="button" className="btn btn-primary btn-sm" onClick={loadQr}>
                        <RefreshCw size={13} />
                        刷新二维码
                      </button>
                    </div>
                  )}
                </>
              )}

              {!qrImageUrl && qrStatus === 'error' && (
                <div className="qr-placeholder">
                  <span style={{ color: 'var(--status-danger)' }}>
                    {qrMessage || '生成二维码失败'}
                  </span>
                  <button type="button" className="btn btn-primary btn-sm" onClick={loadQr}>
                    <RefreshCw size={13} />
                    重试
                  </button>
                </div>
              )}
            </div>

            <div className="qr-status-row">
              {qrStatus === 'waiting' && (
                <span className="qr-hint">请使用手机「斗鱼 App」扫描上方二维码</span>
              )}
              {qrStatus === 'scanned' && (
                <span className="qr-hint success">扫描成功！请在手机上点击确认登录</span>
              )}
              {(qrStatus === 'expired' || qrStatus === 'error') && qrMessage && (
                <span className="qr-hint error">{qrMessage}</span>
              )}
            </div>

            <button type="button" className="btn btn-ghost btn-sm" onClick={loadQr}>
              <RefreshCw size={13} />
              换一张二维码
            </button>
          </div>
        ) : (
          <form className="cookie-login-form" onSubmit={handleCookieSubmit}>
            <div className="cookie-guide">
              <div>1. 在浏览器打开并登录 <strong>www.douyu.com</strong></div>
              <div>2. 按 F12 打开开发者工具 → Network，复制任意请求头中的完整 <code>Cookie</code> 粘贴到下方</div>
            </div>

            <textarea
              className="cookie-textarea"
              rows={4}
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              placeholder="粘贴包含 acf_uid / acf_lt / acf_stk 等字段的 Cookie 字符串…"
              aria-label="Douyu Cookie"
            />

            {cookieError && <div className="form-error">{cookieError}</div>}

            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                取消
              </button>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={cookieSubmitting}
              >
                {cookieSubmitting ? (
                  <>
                    <Loader2 size={14} className="spin" />
                    验证中…
                  </>
                ) : (
                  '验证并登录'
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
