import { useRef } from 'react';
import { UploadCloud } from 'lucide-react';

export function download(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function FilePicker({ label, file, onChange, accept }) {
  const input = useRef(null);
  return <div className="file-picker" onDragOver={(event) => event.preventDefault()}
    onDrop={(event) => { event.preventDefault(); onChange(event.dataTransfer.files[0]); }}>
    <UploadCloud size={22} aria-hidden="true" />
    <button type="button" className="text-button" onClick={() => input.current.click()}>{file ? file.name : label}</button>
    <span>{file ? Math.ceil(file.size / 1024) + ' KiB' : 'Choose a file or drop it here'}</span>
    <input ref={input} type="file" hidden accept={accept}
      onChange={(event) => { onChange(event.target.files[0]); event.target.value = ''; }} />
    {file && <button type="button" className="text-button" onClick={() => onChange(undefined)}>Remove file</button>}
  </div>;
}
