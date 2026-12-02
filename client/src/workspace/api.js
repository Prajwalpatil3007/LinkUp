import api from '../services/api';
export const workspaceAPI = (id) => {
  const path = `/projects/${id}/workspace`;
  return {
    load: () => api.get(path).then((response) => response.data),
    send: (method, endpoint, body) =>
      api.request({ method, url: path + endpoint, data: body }).then((response) => response.data),
    upload: (file, folder = '', fileId = '') => {
      const data = new FormData();
      data.append('file', file);
      data.append('folder', folder);
      if (fileId) data.append('fileId', fileId);
      return api
        .post(`${path}/files/upload`, data, { headers: { 'Content-Type': 'multipart/form-data' } })
        .then((response) => response.data);
    },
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
