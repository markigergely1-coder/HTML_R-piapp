/**
 * Firebase Functions — Cloud backend.
 *
 * Funkciók:
 *   - sendBillingEmails: Gmail SMTP-n keresztül elküld N db személyre szabott
 *     emailt, és opcionálisan egy admin összesítőt PDF csatolmánnyal.
 *   - tuesdayReminder:      schedulált push (kedd 9:00) — re-export ./notifications-ből
 *   - onCancellation:       Firestore trigger — re-export
 *   - onAttendanceFullTeam: Firestore trigger — re-export
 *
 * Secrets (firebase functions:secrets:set GMAIL_USER, GMAIL_PASS):
 *   - GMAIL_USER: a küldő Gmail cím (pl. ropiplabda.app@gmail.com)
 *   - GMAIL_PASS: a Gmail App Password (NEM a fiók-jelszó!)
 */

import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2';
import { initializeApp } from 'firebase-admin/app';
import * as nodemailer from 'nodemailer';
import {
  renderPersonalHtml,
  renderAdminSummaryHtml,
  type PersonalEmail,
} from './emailTemplates';
import { ADMIN_EMAILS } from './config';

// Runtime: Node.js 22 (upgraded from 20)
setGlobalOptions({ region: 'europe-west1', maxInstances: 3 });

// Firebase Admin SDK inicializálás (csak egyszer)
initializeApp();

// Push notification function-ök re-exportja
export { tuesdayReminder, onCancellation, onAttendanceFullTeam } from './notifications';

// Email invoice processing re-exportja
export { syncInvoicesFromEmail } from './invoiceSync';

// Heti jelenlét-import a Facebook-táblázatból (csütörtök hajnal)
export { importAttendanceFromSheet } from './sheetImport';

// Diagnosztika oldalról hívható teszt push (admin-only).
// A megadott member összes engedélyezett eszközére küld push-t, NEM ellenőrzi
// a prefs-et (mert tesztelni akarjuk a működést). Visszatér eszköz-szintű
// részletekkel: melyik eszköz fogadta, melyik bukott el, miért.
import { sendRawPushToMember } from './notifications';

interface TestPushResult {
  sent: number;
  failed: number;
  devices: { device: string; ok: boolean; reason?: string }[];
}

export const sendTestPush = onCall(
  { cors: true, timeoutSeconds: 30 },
  async (req): Promise<TestPushResult> => {
    const userEmail = req.auth?.token?.email?.toLowerCase() ?? '';
    if (!userEmail) {
      throw new HttpsError('unauthenticated', 'Bejelentkezés szükséges.');
    }
    if (!ADMIN_EMAILS.has(userEmail)) {
      throw new HttpsError('permission-denied', 'Csak admin küldhet teszt push-t.');
    }
    const memberId = (req.data?.memberId as string | undefined)?.trim();
    if (!memberId) {
      throw new HttpsError('invalid-argument', 'memberId paraméter szükséges.');
    }
    const result = await sendRawPushToMember(memberId, {
      title: '🧪 Teszt push',
      body: `Diagnosztika — ${new Date().toLocaleString('hu-HU', { timeZone: 'Europe/Budapest' })}`,
      tag: `test-${Date.now()}`,
      url: '/#/diagnostics',
    });
    return result;
  },
);

const GMAIL_USER = defineSecret('GMAIL_USER');
const GMAIL_PASS = defineSecret('GMAIL_PASS');



interface SendBillingEmailsInput {
  year: number;
  monthName: string;
  personal: PersonalEmail[];
  adminEmail?: string;       // ha megadva, küld admin összesítőt is
  adminSummaryRows?: { name: string; count: number; amount: number }[];
  /** Base64 encoded PDF (admin email csatolmánynak) */
  pdfBase64?: string;
}

interface SendResult {
  totalRequested: number;
  personalSent: number;
  personalFailed: { to: string; reason: string }[];
  adminSent: boolean;
  adminError?: string;
}

export const sendBillingEmails = onCall(
  {
    secrets: [GMAIL_USER, GMAIL_PASS],
    cors: true,
    timeoutSeconds: 120,
  },
  async (req): Promise<SendResult> => {
    // 1) Auth ellenőrzés
    const userEmail = req.auth?.token?.email?.toLowerCase() ?? '';
    if (!userEmail) {
      throw new HttpsError('unauthenticated', 'Bejelentkezés szükséges.');
    }
    if (!ADMIN_EMAILS.has(userEmail)) {
      throw new HttpsError('permission-denied', 'Csak admin használhatja.');
    }

    // 2) Input validáció
    const input = req.data as SendBillingEmailsInput;
    if (!input || !Array.isArray(input.personal)) {
      throw new HttpsError('invalid-argument', 'Hibás bemenet.');
    }
    if (input.personal.length === 0 && !input.adminEmail) {
      throw new HttpsError('invalid-argument', 'Nincs kit / mit küldeni.');
    }

    // 3) SMTP transport
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: GMAIL_USER.value(),
        pass: GMAIL_PASS.value(),
      },
    });

    const result: SendResult = {
      totalRequested: input.personal.length,
      personalSent: 0,
      personalFailed: [],
      adminSent: false,
    };

    // 4) Személyes emailek
    for (const p of input.personal) {
      try {
        const html = renderPersonalHtml(input.year, input.monthName, p);
        await transporter.sendMail({
          from: `"Röpi App 🏐" <${GMAIL_USER.value()}>`,
          to: p.to,
          subject: `🏐 Röpi elszámolás — ${input.year}. ${input.monthName}`,
          html,
        });
        result.personalSent++;
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        result.personalFailed.push({ to: p.to, reason });
      }
    }

    // 5) Admin összesítő (opcionális, PDF-fel)
    if (input.adminEmail) {
      try {
        const html = renderAdminSummaryHtml(input.year, input.monthName, input.adminSummaryRows ?? []);
        const mailOptions: nodemailer.SendMailOptions = {
          from: `"Röpi App 🏐" <${GMAIL_USER.value()}>`,
          to: input.adminEmail,
          subject: `[Admin] 🏐 Teljes elszámolás — ${input.year}. ${input.monthName}`,
          html,
        };
        if (input.pdfBase64) {
          mailOptions.attachments = [
            {
              filename: `Admin_Elszamolas_${input.year}_${input.monthName.replace(/\s+/g, '_')}.pdf`,
              content: input.pdfBase64,
              encoding: 'base64',
              contentType: 'application/pdf',
            },
          ];
        }
        await transporter.sendMail(mailOptions);
        result.adminSent = true;
      } catch (err) {
        result.adminError = err instanceof Error ? err.message : String(err);
      }
    }

    return result;
  },
);
