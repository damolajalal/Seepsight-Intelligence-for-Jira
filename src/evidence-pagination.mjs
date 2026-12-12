export function getEvidenceChunkWindow(chunkSizes, offset, limit) {
  const start = Math.max(0, Math.floor(Number(offset) || 0));
  const size = Math.max(1, Math.floor(Number(limit) || 1));
  const sizes = Array.isArray(chunkSizes) ? chunkSizes.map((value) => Math.max(0, Math.floor(Number(value) || 0))) : [];
  let cursor = 0;
  let firstChunk = -1;
  let lastChunk = -1;
  let skip = 0;
  for (let index = 0; index < sizes.length; index += 1) {
    const next = cursor + sizes[index];
    if (firstChunk < 0 && start < next) {
      firstChunk = index;
      skip = start - cursor;
    }
    if (firstChunk >= 0 && cursor < start + size && next > start) lastChunk = index;
    cursor = next;
    if (cursor >= start + size) break;
  }
  if (firstChunk < 0 || lastChunk < firstChunk) return null;
  return { firstChunk, lastChunk, skip };
}
