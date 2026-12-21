/**
 * Email HTML sablonok (tiszta függvények — tesztelhetők Firebase nélkül).
 */

export interface PersonalEmail {
  to: string;
  name: string;
  count: number;
  amount: number;
  /** Opcionális vendég-részletek a "Saját + vendég X" bontáshoz */
  guestDetails?: {
    ownCount: number;
    ownCost: number;
    guests: { name: string; count: number; cost: number }[];
  };
}

// ─────────────────────────────────────────────────────────────────

export function fmtHuf(n: number): string {
  return `${Math.round(n).toLocaleString('hu-HU')} Ft`.replace(/,/g, ' ');
}

export function renderPersonalHtml(year: number, monthName: string, p: PersonalEmail): string {
  const firstName = (p.name.split(/\s+/)[0] ?? p.name).trim();
  const hasGuests = !!(p.guestDetails && p.guestDetails.guests.length > 0);

  let detailRows = '';
  if (hasGuests && p.guestDetails) {
    const gd = p.guestDetails;
    detailRows += `
      <tr style="background:#f9f9f9;">
        <td style="padding:10px; color:#555;">👤 Saját részvétel</td>
        <td style="padding:10px; text-align:right; color:#555;">${gd.ownCount} alkalom</td>
      </tr>
      <tr style="background:#f9f9f9;">
        <td style="padding:10px; color:#555;">👤 Saját díj</td>
        <td style="padding:10px; text-align:right; color:#555;">${fmtHuf(gd.ownCost)}</td>
      </tr>`;
    for (const g of gd.guests) {
      detailRows += `
        <tr style="background:#fff8e1;">
          <td style="padding:10px; color:#8a6d00;">🧑‍🤝‍🧑 Vendég: ${escapeHtml(g.name)}</td>
          <td style="padding:10px; text-align:right; color:#8a6d00;">${g.count} alkalom</td>
        </tr>
        <tr style="background:#fff8e1;">
          <td style="padding:10px; color:#8a6d00;">💸 ${escapeHtml(g.name)} díja</td>
          <td style="padding:10px; text-align:right; color:#8a6d00;">${fmtHuf(g.cost)}</td>
        </tr>`;
    }
  }

  return `
    <html>
      <body style="font-family: Arial, sans-serif; color: #333; max-width: 520px; margin: auto;">
        <div style="background: #f8f8f8; border-radius: 12px; padding: 28px;">
          <h2 style="color: #4a90d9; margin-top:0;">🏐 Havi Röpi Elszámolás</h2>
          <p>Szia <strong>${escapeHtml(firstName)}</strong>!</p>
          <p>Elkészült a <strong>${year}. ${escapeHtml(monthName)}</strong> havi elszámolás.</p>
          <table style="width:100%; border-collapse: collapse; margin: 16px 0;">
            <tr style="background:#4a90d9; color:white;">
              <th style="padding:12px; text-align:left;">Megnevezés</th>
              <th style="padding:12px; text-align:right;">Részlet</th>
            </tr>
            ${detailRows}
            <tr style="background:#eaf4ff;">
              <td style="padding:12px;"><strong>📅 Összes részvétel</strong></td>
              <td style="padding:12px; text-align:right;"><strong>${p.count} alkalom</strong></td>
            </tr>
            <tr style="background:#fff;">
              <td style="padding:14px; font-size:1.1em;">💰 <strong>Fizetendő összeg</strong></td>
              <td style="padding:14px; font-size:1.3em; text-align:right; color:#e74c3c;"><strong>${fmtHuf(p.amount)}</strong></td>
            </tr>
          </table>
          ${hasGuests ? '<p style="color:#888; font-size:0.9em;">ℹ️ A fizetendő összeg tartalmazza a vendégeid terembérleti díját is.</p>' : ''}
          <p>Kérlek utald el a fenti összeget a szokásos számlaszámra! 🙏</p>
          <hr style="border:none; border-top:1px solid #ddd; margin:20px 0;">
          <p style="font-size:0.8em; color:#aaa; margin:0;">Ez egy automatikus üzenet — Röpi App Pro 🏐</p>
        </div>
      </body>
    </html>`;
}

export function renderAdminSummaryHtml(
  year: number,
  monthName: string,
  rows: { name: string; count: number; amount: number }[],
): string {
  const tableRows = rows.map((r) => `
    <tr>
      <td style="padding:8px; border-bottom:1px solid #eee;">${escapeHtml(r.name)}</td>
      <td style="padding:8px; text-align:center;">${r.count}</td>
      <td style="padding:8px; text-align:right; color:#e74c3c;"><strong>${fmtHuf(r.amount)}</strong></td>
    </tr>
  `).join('');
  const total = rows.reduce((s, r) => s + r.amount, 0);

  return `
    <html>
      <body style="font-family: Arial, sans-serif; color: #333; max-width: 620px; margin: auto;">
        <div style="background: #f8f8f8; border-radius: 12px; padding: 28px;">
          <h2 style="color: #4a90d9; margin-top:0;">📊 Admin Összesítő — ${year}. ${escapeHtml(monthName)}</h2>
          <table style="width:100%; border-collapse: collapse;">
            <tr style="background:#4a90d9; color:white;">
              <th style="padding:10px; text-align:left;">Név</th>
              <th style="padding:10px; text-align:center;">Részvétel</th>
              <th style="padding:10px; text-align:right;">Fizetendő</th>
            </tr>
            ${tableRows}
            <tr style="background:#eaf4ff; font-weight:bold;">
              <td style="padding:10px;">ÖSSZESEN</td>
              <td></td>
              <td style="padding:10px; text-align:right; color:#4a90d9;">${fmtHuf(total)}</td>
            </tr>
          </table>
          <p style="margin-top:20px;">A részletes PDF csatolva. 📎</p>
          <hr style="border:none; border-top:1px solid #ddd; margin:20px 0;">
          <p style="font-size:0.8em; color:#aaa; margin:0;">Röpi App Pro — Admin értesítő 🏐</p>
        </div>
      </body>
    </html>`;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
