import PageShell from '../../components/layout/PageShell';
import RewardsAdminPanel from '../dashboard/RewardsAdminPanel';

/**
 * Admin-only page: /painter-rewards
 * Sticker generation, reward rates, claims & UPI payouts and painter management.
 * (Previously this panel was embedded at the bottom of the Dashboard.)
 */
export default function PainterRewardsPage() {
  return (
    <PageShell>
      <RewardsAdminPanel />
    </PageShell>
  );
}