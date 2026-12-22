/** The phone's share sheet where there is one, else copy. Resolves true when it copied (so the button
 *  can say so). */
export async function shareText(text: string, url: string) {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'Pinger', text, url });
      return false;
    }
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return true;
  } catch {
    return false; // share sheet dismissed
  }
}
