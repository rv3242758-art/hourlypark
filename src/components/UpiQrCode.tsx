import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import QRCode from 'qrcode';

interface UpiQrCodeProps {
  value: string;
  size?: number;
  showDownload?: boolean;
  downloadFileName?: string;
}

export function UpiQrCode({
  value,
  size = 184,
  showDownload = false,
  downloadFileName = 'upi-payment-qr.png',
}: UpiQrCodeProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setError(false);
    QRCode.toDataURL(value, {
      width: Math.max(size, 320),
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div
        className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-4 text-center text-xs text-slate-500"
        style={{ width: size, height: size }}
      >
        QR unavailable. Use the mobile number or UPI ID below.
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        className="animate-pulse rounded-xl border border-slate-200 bg-slate-100"
        style={{ width: size, height: size }}
      />
    );
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <img
        src={dataUrl}
        alt="UPI Payment QR Code"
        width={size}
        height={size}
        className="rounded-xl border border-slate-200 bg-white"
      />
      {showDownload && (
        <a
          href={dataUrl}
          download={downloadFileName}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>Save QR</span>
        </a>
      )}
    </div>
  );
}
