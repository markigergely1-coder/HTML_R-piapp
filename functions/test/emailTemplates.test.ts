import { describe, it, expect } from 'vitest';
import { fmtHuf, renderPersonalHtml, renderAdminSummaryHtml, escapeHtml, type PersonalEmail } from '../src/emailTemplates';
import { ADMIN_EMAILS } from '../src/config';

const text = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

describe('escapeHtml', () => {
  it('minden veszélyes karaktert kódol', () => {
    expect(escapeHtml(`<script>alert("x") & 'y'</script>`)).toBe(
      '&lt;script&gt;alert(&quot;x&quot;) &amp; &#039;y&#039;&lt;/script&gt;',
    );
  });

  it('a sima szöveget változatlanul hagyja', () => {
    expect(escapeHtml('Csenge Domokos')).toBe('Csenge Domokos');
  });
});

describe('fmtHuf', () => {
  it('kerekít és Ft-ot ír', () => {
    expect(fmtHuf(6899.6)).toMatch(/^6\s?900 Ft$/);
    expect(fmtHuf(103_520)).toMatch(/^103\s520 Ft$/);
  });
});

describe('renderPersonalHtml', () => {
  const p: PersonalEmail = { to: 'x@example.com', name: 'Csenge Domokos', count: 3, amount: 6900 };

  it('keresztnévvel köszön, és tartalmazza a hónapot, alkalmakat, összeget', () => {
    const t = text(renderPersonalHtml(2026, 'Május', p));
    expect(t).toContain('Szia Csenge !');
    expect(t).toContain('2026. Május');
    expect(t).toContain('3 alkalom');
    expect(t).toMatch(/6\s?900 Ft/);
  });

  it('vendég nélkül nincs vendég-sor és vendég megjegyzés', () => {
    const html = renderPersonalHtml(2026, 'Május', p);
    expect(html).not.toContain('Vendég:');
    expect(html).not.toContain('vendégeid');
  });

  it('vendégekkel részletezi a saját és a vendég díjat', () => {
    const html = renderPersonalHtml(2026, 'Május', {
      ...p,
      count: 5,
      amount: 11_500,
      guestDetails: { ownCount: 3, ownCost: 6900, guests: [{ name: 'Kati', count: 2, cost: 4600 }] },
    });
    const t = text(html);
    expect(t).toContain('Saját részvétel');
    expect(t).toContain('Vendég: Kati');
    expect(t).toMatch(/4\s?600 Ft/);
    expect(t).toContain('vendégeid');
  });

  it('a nevekben lévő HTML-t kódolja (nincs HTML injection)', () => {
    const html = renderPersonalHtml(2026, '<b>Május</b>', { ...p, name: '<img src=x onerror=alert(1)> Hacker' });
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>Május</b>');
    expect(html).toContain('&lt;img');
  });
});

describe('renderAdminSummaryHtml', () => {
  const rows = [
    { name: 'Anna', count: 4, amount: 9200 },
    { name: 'Béla', count: 2, amount: 4600.4 },
  ];

  it('minden sort és a végösszeget tartalmazza', () => {
    const t = text(renderAdminSummaryHtml(2026, 'Május', rows));
    expect(t).toContain('Admin Összesítő — 2026. Május');
    expect(t).toContain('Anna');
    expect(t).toContain('Béla');
    expect(t).toContain('ÖSSZESEN');
    expect(t).toMatch(/13\s?800 Ft/);
  });

  it('üres listánál 0 Ft összesen', () => {
    expect(text(renderAdminSummaryHtml(2026, 'Május', []))).toMatch(/ÖSSZESEN 0 Ft/);
  });

  it('a nevekben lévő HTML-t kódolja', () => {
    expect(renderAdminSummaryHtml(2026, 'Május', [{ name: '<script>', count: 1, amount: 1 }])).not.toContain('<script>');
  });
});

describe('ADMIN_EMAILS (functions)', () => {
  it('csak kisbetűs címeket tartalmaz (a hívó email kisbetűsítve van)', () => {
    for (const e of ADMIN_EMAILS) expect(e).toBe(e.toLowerCase());
  });
});
