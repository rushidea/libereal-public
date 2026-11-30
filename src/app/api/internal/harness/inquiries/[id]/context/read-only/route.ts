import { NextRequest } from 'next/server';
import { getInquiryContextForHarness, HarnessServiceError } from '@/lib/harness-tools/inquiry-tools-service';
import { handleHarnessInquiryGet } from '@/lib/harness-tools/route-helpers';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  return handleHarnessInquiryGet(req, context, {
    tool: 'get_inquiry_context',
    requiredScope: 'inquiry.read',
    allowSupervisorRead: true,
    run: async (inquiryId) => {
      if (req.nextUrl.searchParams.size !== 0) {
        throw new HarnessServiceError(
          400, 'validation_error', 'INVALID_CONTEXT_MODE', '只读询价入口不接受查询参数',
        );
      }
      // A distinct path fails closed on older websites that ignore /context query options.
      return getInquiryContextForHarness(inquiryId, 'read_only');
    },
  });
}
