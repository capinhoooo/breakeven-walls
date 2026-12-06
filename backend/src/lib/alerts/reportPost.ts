import { prismaQuery } from '../prisma.ts';
import { ALERTS_ACTIVE, PUBLIC_WEB_URL, SAS_CLUSTER } from '../../config/main-config.ts';
import { isSolanaAddress } from '../../utils/addressUtils.ts';
import { escapeHtml, sendMessage } from '../telegram/client.ts';

// AlertLog.mint is required; reports are not tied to a token.
const REPORT_SUBJECT = 'report';
const WEEK = /^\d{4}-W\d{2}$/;

export const explorerAddressUrl = (addr: string): string =>
  `https://explorer.solana.com/address/${addr}${SAS_CLUSTER === 'devnet' ? '?cluster=devnet' : ''}`;

/** Builds the HTML post for a stored report, or null if the report has no usable summary. */
export function reportMessage(week: string, payload: unknown, attestation: string | null): string | null {
  const summary = (payload as { summary?: unknown } | null)?.summary;
  if (!Array.isArray(summary)) return null;
  const bullets = summary.filter((s): s is string => typeof s === 'string' && s.trim() !== '');
  if (!bullets.length) return null;

  const lines = [`<b>Walls Report ${escapeHtml(week)}</b>`, '', ...bullets.map((b) => `• ${escapeHtml(b)}`), ''];
  lines.push(`<a href="${escapeHtml(`${PUBLIC_WEB_URL}/study`)}">Read the full report</a>`);
  if (attestation && isSolanaAddress(attestation)) {
    lines.push(`Report hash attested on Solana ${SAS_CLUSTER}: <a href="${escapeHtml(explorerAddressUrl(attestation))}">${attestation.slice(0, 4)}...${attestation.slice(-4)}</a>`);
  }
  lines.push('', 'Walls computed by Break-Even Walls.', 'On-chain data provided by GeckoTerminal');
  return lines.join('\n');
}

/** Posts a week's report to Telegram once. Returns the message id, or null when skipped. */
export async function postWeeklyReport(week: string): Promise<number | null> {
  if (!ALERTS_ACTIVE) return null;
  if (!WEEK.test(week)) throw new Error(`Invalid report week: ${week}`);
  const where = { mint: REPORT_SUBJECT, kind: 'report', key: week };
  if (await prismaQuery.alertLog.findFirst({ where, select: { id: true } })) return null;

  const report = await prismaQuery.report.findUnique({ where: { week } });
  if (!report) throw new Error(`Report ${week} not found`);
  const text = reportMessage(week, report.payload, report.attestation);
  if (!text) throw new Error(`Report ${week} has no summary`);

  // Claim first so a crash after delivery cannot cause a repost.
  const claim = await prismaQuery.alertLog.create({ data: { ...where, channel: 'telegram', payload: { sha256: report.sha256, attestation: report.attestation } } });
  try {
    const messageId = await sendMessage(text);
    await prismaQuery.alertLog.update({ where: { id: claim.id }, data: { messageId: String(messageId) } });
    console.log(JSON.stringify({ level: 'info', msg: 'report: posted to telegram', week, messageId }));
    return messageId;
  } catch (err) {
    await prismaQuery.alertLog.delete({ where: { id: claim.id } }).catch(() => undefined);
    throw err;
  }
}
