import express, { type Router } from 'express';
import { z } from 'zod';

/** Where the staff app listens. Core only allows http(s) redirects, so this page hands the result on. */
const APP_URL = 'erxespms://auth';

/** The only parameters of core's OAuth answer the app needs. */
const Answer = z.object({
  code: z.string().max(2048).optional(),
  error: z.string().max(200).optional(),
  error_description: z.string().max(1000).optional(),
  state: z.string().max(2048).optional(),
});

const escapeHtml = (text: string) =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

const pageOf = (target: string) => {
  const href = escapeHtml(target);

  return `<!doctype html>
<html lang="mn">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PMS</title>
<script>location.replace("${href}".replaceAll("&amp;", "&"));</script>
</head>
<body>
<p>Апп руу буцаж байна / Returning to the app</p>
<p><a href="${href}">erxespms</a></p>
</body>
</html>
`;
};

/** `/mobile/callback`: core's sign-in sends the staff app's code here, and this sends it to the app. */
export const mobileCallbackRouter = (): Router => {
  const router = express.Router();

  router.get('/', (req, res) => {
    const answer = Answer.safeParse(req.query);
    const params = new URLSearchParams();

    if (answer.success) {
      for (const [key, value] of Object.entries(answer.data)) {
        if (value !== undefined) params.set(key, value);
      }
    }

    res
      .set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
      .type('html')
      .send(pageOf(`${APP_URL}?${params.toString()}`));
  });

  return router;
};
