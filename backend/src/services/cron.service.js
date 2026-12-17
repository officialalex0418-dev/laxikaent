import { Attendance, LocationLog, Distributor, Company } from '../models/index.js';
import { todayStr } from '../utils/dates.js';
import { getOutletLedgerDataset } from '../controllers/distributor.controller.js';
import { generateOutletLedgerPDFBuffer } from './report.service.js';
import { emails } from './email.service.js';

let lastMonthLedgerRunDate = '';

/**
 * BACKGROUND TASKS
 * - Auto checkout users who haven't sent a location ping in 45 minutes.
 * - Monthly distribution of account ledger PDFs to active outlets on the 1st of each month.
 */
export function startCronJobs() {
  console.log('⏲️ Starting Background Cron Jobs...');

  // Run every 5 minutes
  setInterval(async () => {
    try {
      await autoCheckoutInactiveUsers();
      await checkAndRunMonthlyLedgers();
    } catch (err) {
      console.error('Background cron error:', err);
    }
  }, 5 * 60 * 1000);
}

async function autoCheckoutInactiveUsers() {
  const sixtyMinsAgo = new Date(Date.now() - 60 * 60 * 1000);
  const today = todayStr();

  // 1. Find all active attendance records for today
  const activeSessions = await Attendance.find({
    date: today,
    'checkIn.time': { $exists: true },
    'checkOut.time': { $exists: false }
  }).select('staff checkIn.time');

  if (!activeSessions.length) return;

  const staffIds = activeSessions.map(s => s.staff);

  // 2. Fetch last known pings for all active staff in one query (Avoid N+1)
  const lastPings = await LocationLog.aggregate([
    { $match: { staff: { $in: staffIds }, recordedAt: { $gte: sixtyMinsAgo } } },
    { $group: { _id: '$staff', lastPing: { $max: '$recordedAt' } } }
  ]);

  const activeStaffMap = new Map(lastPings.map(p => [p._id.toString(), p.lastPing]));
  const now = new Date();

  for (const session of activeSessions) {
    const lastActivity = activeStaffMap.get(session.staff.toString()) || session.checkIn.time;

    if (lastActivity < sixtyMinsAgo) {
      console.log(`👤 Auto-checking out staff ${session.staff} due to inactivity.`);

      await Attendance.updateOne(
        { _id: session._id },
        {
          $set: {
            checkOut: {
              time: now,
              address: 'System Auto Checkout (Inactivity)',
              deviceInfo: { platform: 'system', model: 'automated' }
            },
            workedMinutes: Math.floor((now - session.checkIn.time) / 60000)
          }
        }
      );
    }
  }
}

async function checkAndRunMonthlyLedgers() {
  const now = new Date();
  // Check if today is the 1st day of the month
  if (now.getDate() === 1) {
    const monthKey = `${now.getFullYear()}-${now.getMonth() + 1}`;
    if (lastMonthLedgerRunDate !== monthKey) {
      lastMonthLedgerRunDate = monthKey;
      console.log(`📅 Starting monthly outlet transaction ledger distribution for ${monthKey}...`);
      await runMonthlyLedgerDistribution();
    }
  }
}

export async function runMonthlyLedgerDistribution() {
  try {
    const outlets = await Distributor.find({ isActive: true, email: { $exists: true, $ne: '' } }).lean();
    if (!outlets.length) return;

    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    const monthYearStr = start.toLocaleString('default', { month: 'long', year: 'numeric' });

    console.log(`📧 Sending monthly PDF ledgers to ${outlets.length} outlets for period: ${monthYearStr}`);

    for (const outlet of outlets) {
      try {
        const company = await Company.findById(outlet.company).lean();
        const ledgerData = await getOutletLedgerDataset(outlet.company, outlet._id, start, end);

        const pdfBuffer = await generateOutletLedgerPDFBuffer({
          companyName: company?.name || 'Laxika Enterprises',
          outletName: outlet.name,
          dateRange: `${start.toLocaleDateString()} to ${end.toLocaleDateString()}`,
          transactions: ledgerData.transactions,
          summary: ledgerData.summary
        });

        await emails.monthlyLedger(outlet.email, {
          outletName: outlet.name,
          monthYear: monthYearStr,
          companyName: company?.name || 'Laxika Enterprises',
          pdfBuffer
        });
      } catch (e) {
        console.error(`Failed to send monthly ledger to ${outlet.name} (${outlet.email}):`, e.message);
      }
    }
  } catch (err) {
    console.error('Monthly ledger distribution error:', err);
  }
}

