export function filterProcurementFindings(findings, options = {}) {
  const offset = Math.max(0, Math.floor(Number(options.offset) || 0));
  const limit = Math.min(100, Math.max(1, Math.floor(Number(options.limit) || 25)));
  const query = String(options.query || '').trim().toLowerCase();
  const severity = String(options.severity || '').trim().toLowerCase();
  const filtered = (Array.isArray(findings) ? findings : []).filter((finding) => {
    const matchesSeverity = !severity || String(finding?.severity || '').toLowerCase() === severity;
    const searchable = [finding?.id, finding?.title, finding?.category, finding?.supplier, finding?.reference, JSON.stringify(finding?.evidence || {})].join(' ').toLowerCase();
    return matchesSeverity && (!query || searchable.includes(query));
  });
  const page = filtered.slice(offset, offset + limit);
  return {
    findings: page,
    offset,
    nextOffset: offset + page.length,
    total: filtered.length,
    hasMore: offset + page.length < filtered.length
  };
}
