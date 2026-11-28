import { withAuth } from '@/lib/auth';
import { failure } from '@/lib/server';
import { readEventFinance } from '@/lib/event-finance-store';
import { financeCsv } from '@/lib/event-finance';
export const GET = withAuth(
  async (request: Request, context: { params: Promise<{ id: string }> }) => {
    try {
      const query = Object.fromEntries(new URL(request.url).searchParams);
      const report = await readEventFinance((await context.params).id, query);
      return query.format === 'csv'
        ? new Response(financeCsv(report), {
            headers: {
              'Content-Type': 'text/csv;charset=utf-8',
              'Content-Disposition':
                'attachment; filename="ticket-payments.csv"',
              'Cache-Control': 'no-store',
            },
          })
        : Response.json(report, { headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      return failure(error);
    }
  },
);
