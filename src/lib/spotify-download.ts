export async function fetchSpotifyAudio(params: URLSearchParams): Promise<Blob> {
  const response = await fetch(`/api/download/spotify?${params}`, {
    signal: AbortSignal.timeout(120000),
  });
  const type = response.headers.get('content-type')?.toLowerCase() || '';
  if (type.includes('json')) {
    const data = await response.json();
    throw new Error(data.message || data.error || `Download failed (${response.status})`);
  }
  if (!response.ok) throw new Error(`Download failed (${response.status})`);
  if (!type.startsWith('audio/') && !type.includes('application/octet-stream')) {
    throw new Error('The server did not return an audio file. Please try again later.');
  }
  const blob = await response.blob();
  if (!blob.size) throw new Error('The audio file is empty. Please try again.');
  return blob;
}

export function saveSpotifyAudio(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filename.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '').trim() || 'spotify-track'}.mp3`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}