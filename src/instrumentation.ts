export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { ensurePrivateMediaStorage } = await import('./lib/media-storage');
    await ensurePrivateMediaStorage();
  }
}
