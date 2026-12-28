import { describe, expect, it, vi } from 'vitest';
import { executeShareAction, type ShareAdapter } from '../../src/ui/share-card';

function makeDummyFile(): File {
  return new File([new Uint8Array([137, 80, 78, 71])], 'drill-grade.png', {
    type: 'image/png',
  });
}

describe('executeShareAction', () => {
  it('returns "shared" when canShareFiles is true and shareFile resolves', async () => {
    const file = makeDummyFile();
    const caption = 'Official Drill Grade: S | 62.4s | 0 bonks — CERTIFIED DRILL MARSHAL!';
    const shareFile = vi.fn().mockResolvedValue(undefined);
    const adapter: ShareAdapter = {
      canShareFiles: vi.fn().mockReturnValue(true),
      shareFile,
      downloadBlob: vi.fn(),
      copyText: vi.fn().mockResolvedValue(true),
    };

    const result = await executeShareAction(file, caption, adapter);

    expect(result).toBe('shared');
    expect(adapter.canShareFiles).toHaveBeenCalledWith(file);
    expect(shareFile).toHaveBeenCalledTimes(1);
    expect(shareFile).toHaveBeenCalledWith({
      files: [file],
      text: caption,
      title: 'Duck, Cover, and Parkour!',
    });
  });

  it('returns "fallback" without throwing when canShareFiles returns false', async () => {
    const file = makeDummyFile();
    const shareFile = vi.fn().mockResolvedValue(undefined);
    const adapter: ShareAdapter = {
      canShareFiles: vi.fn().mockReturnValue(false),
      shareFile,
      downloadBlob: vi.fn(),
      copyText: vi.fn().mockResolvedValue(true),
    };

    const result = await executeShareAction(file, 'Caption text', adapter);

    expect(result).toBe('fallback');
    expect(shareFile).not.toHaveBeenCalled();
  });

  it('returns "fallback" without throwing when shareFile rejects (e.g. WebView denial or AbortError)', async () => {
    const file = makeDummyFile();
    const abortErr = new Error('Share canceled or blocked in WebView');
    abortErr.name = 'AbortError';
    const adapter: ShareAdapter = {
      canShareFiles: vi.fn().mockReturnValue(true),
      shareFile: vi.fn().mockRejectedValue(abortErr),
      downloadBlob: vi.fn(),
      copyText: vi.fn().mockResolvedValue(true),
    };

    await expect(executeShareAction(file, 'Caption text', adapter)).resolves.toBe('fallback');
  });
});
