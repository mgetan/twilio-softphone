// Utility to merge Twilio cloud call records with local browser call logs without duplicates

function normalizePhoneDigits(num) {
  if (!num || typeof num !== 'string') return '';
  const digits = num.replace(/\D/g, '');
  // Strip leading country code '1' for 11-digit US numbers so +15551234567 matches 5551234567
  if (digits.length === 11 && digits.startsWith('1')) {
    return digits.slice(1);
  }
  return digits || num.trim().toLowerCase();
}

function getExternalParty(call) {
  if (!call) return '';
  return call.direction === 'outbound' ? call.to || '' : call.from || '';
}

export function mergeCallHistory(cloudCalls = [], localCalls = []) {
  if (!Array.isArray(cloudCalls) || cloudCalls.length === 0) {
    return [...(localCalls || [])].sort((a, b) => {
      const tA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const tB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return tB - tA;
    });
  }

  const merged = [...cloudCalls];

  for (const local of localCalls || []) {
    const localDir = local.direction || 'outbound';
    const localParty = normalizePhoneDigits(getExternalParty(local));
    const localTime = local.timestamp ? new Date(local.timestamp).getTime() : 0;

    // Check if an authoritative Twilio cloud record already represents this call
    const hasCloudMatch = cloudCalls.some((cloud) => {
      if ((cloud.direction || '') !== localDir) return false;
      const cloudParty = normalizePhoneDigits(getExternalParty(cloud));
      if (!localParty || !cloudParty || localParty !== cloudParty) return false;
      const cloudTime = cloud.timestamp ? new Date(cloud.timestamp).getTime() : 0;
      return Math.abs(localTime - cloudTime) <= 120000;
    });

    if (!hasCloudMatch) {
      merged.push(local);
    }
  }

  merged.sort((a, b) => {
    const tA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
    const tB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
    return tB - tA;
  });

  return merged;
}
