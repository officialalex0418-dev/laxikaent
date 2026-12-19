import { Card, EmptyState } from '@/components/ui';
import { ShoppingBag } from 'lucide-react';

export default function PurchaseOrderList() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Purchase Orders</h1>
        <p className="text-xs text-slate-500">Create, manage and track purchase orders with suppliers.</p>
      </div>

      <Card>
        <EmptyState
          icon={ShoppingBag}
          title="Purchase Orders Module"
          subtitle="Purchase order creation and workflow management will be available here."
        />
      </Card>
    </div>
  );
}
