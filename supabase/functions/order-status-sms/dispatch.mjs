const messageIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function messageFor({ event, tracking_id }, isTest) {
  const prefix = isTest ? 'HALLO TEST' : 'HALLO Logistics';
  return event === 'placed'
    ? `${prefix}: Ajajni kee galmaa'eera. Lakkoofsa hordoffii: ${tracking_id}.`
    : `${prefix}: Fe'umsi ajaja ${tracking_id} bakka geessuutti ga'eera. Galatoomi.`;
}

export function createAfroMessageSender({ token, identifier, sender, isTest, fetcher = fetch }) {
  return async function send(job) {
    try {
      const response = await fetcher('https://api.afromessage.com/api/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: identifier,
          sender,
          to: job.recipient,
          message: messageFor(job, isTest),
          callback: '',
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
      });
      if (response.ok) {
        const result = await response.json();
        const messageId = result?.response?.message_id;
        if (result?.acknowledge === 'success' && typeof messageId === 'string' && messageIdPattern.test(messageId)) {
          return { state: 'accepted', messageId };
        }
        if (result?.acknowledge === 'error' || result?.acknowledge === 'failed') {
          return { state: 'rejected', messageId: null };
        }
      }
      if ([400, 401, 403, 422, 429].includes(response.status)) {
        return { state: 'rejected', messageId: null };
      }
    } catch {
      // A transport failure can occur after the provider has accepted the SMS.
    }
    return { state: 'needs_review', messageId: null };
  };
}

export async function dispatchOrderStatusSms({ claim, finish, send }) {
  const counts = { accepted: 0, rejected: 0, needs_review: 0 };
  for (let count = 0; count < 4; count++) {
    const job = await claim();
    if (!job) break;
    const result = await send(job);
    await finish(job.id, result);
    counts[result.state]++;
  }
  return counts;
}
