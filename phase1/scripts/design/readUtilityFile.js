// The file never goes through the bill attachment upload flow.
export async function readUtilityFile(file, signal, onProgress) {
  if (!file?.size || file.size > 12 * 1024 * 1024) throw Error('size');
  const bytes = await file.arrayBuffer();
  if (signal.aborted) throw Error('cancelled');
  const head = String.fromCharCode(...new Uint8Array(bytes, 0, Math.min(12, bytes.byteLength)));
  const pdf = head.startsWith('%PDF-');
  const image = head.startsWith('\x89PNG\r\n\x1a\n') || head.startsWith('\xff\xd8\xff') ||
    /^....ftyp(heic|heix|hevc|hevx|mif1)/s.test(head);
  if (!pdf && !image) throw Error('format');
  if (pdf && file.size > 5 * 1024 * 1024) throw Error('size');
  onProgress(pdf ? 'Reading the PDF…' : 'Preparing image recognition…');
  return new Promise((resolve, reject) => {
    const worker = new Worker('/bill-reader/' + (pdf ? 'pdf' : 'image') + '.js');
    const timeout = setTimeout(() => stop('timeout'), pdf ? 30000 : 90000);
    const cancel = () => stop('cancelled');
    function stop(reason, result) {
      clearTimeout(timeout);
      signal.removeEventListener('abort', cancel);
      worker.terminate();
      if (result) resolve(result);
      else reject(Error(reason));
    }
    signal.addEventListener('abort', cancel, { once: true });
    worker.onerror = event => {
      event.preventDefault();
      stop('failed');
    };
    worker.onmessage = ({ data }) => {
      if (Number.isFinite(data.progress)) onProgress('Reading the image · ' + data.progress + '%');
      // PDF.js also sends a worker-ready handshake before extraction.
      else if (data.error || data.result) stop('failed', data.result);
    };
    worker.postMessage(bytes, [bytes]);
  });
}
