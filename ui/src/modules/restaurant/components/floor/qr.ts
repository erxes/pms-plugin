import { skipToken, useQuery } from '@tanstack/react-query';
import QRCode from 'qrcode';

/** The page a table's QR code opens on the property's website, `https://<domain>/t/<table id>`. */
export const tableLink = (domain: string, tableId: string) => `https://${domain}/t/${tableId}`;

/** M recovers a code with a seventh of it scratched or stained, as table codes get. */
const OPTIONS = { errorCorrectionLevel: 'M', margin: 2 } as const;

/** A link's QR code as a PNG and an SVG, each a data address to show or download. */
export const qrCodesOf = async (link: string) => {
  const [png, svg] = await Promise.all([
    QRCode.toDataURL(link, { ...OPTIONS, width: 1024 }),
    QRCode.toString(link, { ...OPTIONS, type: 'svg' }),
  ]);

  return { png, svg, svgUrl: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` };
};

/** A table's link and QR codes, made in the browser from the website's domain; none without one. */
export const useTableQr = (domain: string, tableId: string) => {
  const link = domain ? tableLink(domain, tableId) : null;

  const codes = useQuery({
    queryKey: ['pms', 'qr', link],
    queryFn: link ? () => qrCodesOf(link) : skipToken,
    staleTime: Number.POSITIVE_INFINITY,
  });

  return { link, codes: codes.data };
};

/** A file name from a table's name: "Terrace 2" → "Terrace_2". */
export const fileNameOf = (name: string) => name.replaceAll(/[^\p{L}\p{N}-]+/gu, '_');
