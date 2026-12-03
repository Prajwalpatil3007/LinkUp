import api from '../services/api';
export const workspaceAPI = (id) => {
  const path = `/projects/${id}/workspace`;
  return {
    load: () => api.get(path).then((response) => response.data),
    send: (method, endpoint, body) =>
      api.request({ method, url: path + endpoint, data: body }).then((response) => response.data),
    upload: (file, folder = '', fileId = '', onProgress) => {
      const data = new FormData();
      data.append('file', file);
      data.append('folder', folder);
      if (fileId) data.append('fileId', fileId);
      return api
        .post(`${path}/files/upload`, data, {
          headers: { 'Content-Type': 'multipart/form-data' },
          onUploadProgress: (event) => {
            if (event.total && onProgress)
              onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
          },
        })
        .then((response) => response.data);
    },
    signedUrl: (file, version, disposition = 'attachment') =>
      api
        .get(`${path}/files/${file._id}/signed-url`, {
          params: { ...(version === undefined ? {} : { version }), disposition },
        })
        .then((response) => response.data.url),
    download: (file, version) =>
      api
        .get(`${path}/files/${file._id}/download`, {
          responseType: 'blob',
          params: version === undefined ? {} : { version },
        })
        .then((response) => response.data),
  };
};
export function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
