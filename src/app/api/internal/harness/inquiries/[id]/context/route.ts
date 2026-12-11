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
    run: async (inquiryId) => {
      // Authorization has already succeeded. Never let a malformed read-only request
      // silently fall back to the legacy expiry-settling Worker path.
      const modes = req.nextUrl.searchParams.getAll('mode');
      if (modes.length > 0 && (modes.length !== 1 || modes[0] !== 'read_only')) {
        throw new HarnessServiceError(
          400, 'validation_error', 'INVALID_CONTEXT_MODE', '查询模式仅支持单个 mode=read_only 参数',
        );
      }
      return getInquiryContextForHarness(inquiryId, modes.length === 1 ? 'read_only' : 'default');
    },
  });
}
