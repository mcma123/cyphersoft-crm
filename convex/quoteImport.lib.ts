export function normalizeLegacyImportKey(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function matchWords(value: string) {
  return new Set(
    value
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 1),
  );
}

export function legacyOrganizationNameScore(source: string, candidate: string) {
  const sourceKey = normalizeLegacyImportKey(source);
  const candidateKey = normalizeLegacyImportKey(candidate);
  if (!sourceKey || !candidateKey) return 0;
  if (sourceKey === candidateKey) return 1;
  const shorter = Math.min(sourceKey.length, candidateKey.length);
  const longer = Math.max(sourceKey.length, candidateKey.length);
  if (
    shorter / longer >= 0.8 &&
    (sourceKey.includes(candidateKey) || candidateKey.includes(sourceKey))
  ) {
    return 0.9;
  }
  const sourceWords = matchWords(source);
  const candidateWords = matchWords(candidate);
  const intersection = [...sourceWords].filter((word) => candidateWords.has(word)).length;
  return intersection / Math.max(sourceWords.size, candidateWords.size, 1);
}

const legacyProductSkuAliases: Record<string, string> = {
  payrollsuiteannuallicence: "PAY-SUITE-ANL",
  payrolllicence: "PAY-SUITE-ANL",
  cloudbackup1tb: "BKP-CLOUD-1TB",
  premiumsupportplan: "SUP-PREM-12M",
  onboardingworkshop: "SVC-ONB-HALF",
};

export function legacyProductAliasSku(sourceDescription: string) {
  return legacyProductSkuAliases[normalizeLegacyImportKey(sourceDescription)];
}

export function legacyProductSkuSeed(value: string) {
  let hash = 2166136261;
  for (const character of normalizeLegacyImportKey(value)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return `LEGACY-${(hash >>> 0).toString(36).toUpperCase()}`;
}
