import React, { useRef, useState } from 'react';
import { api, params } from '../api/client.js';
import { ActionForm, Badge, Box, Dialog, Feedback, Field, List, SearchField, Table, useDebounced, useEmployeeNames } from '../components/ui.jsx';

export default function ProjectCitizens({ projectId, director, refresh = 0 }) {
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [saving, setSaving] = useState(false);
  const listRef = useRef(null);
  const requestKey = useRef(null);
  const term = useDebounced(search);
  const names = useEmployeeNames(director);
  const path = '/projects/' + projectId + '/citizens';
  async function save(values) {
    setSaving(true);
    try {
      const editingId = editor.projectCitizenId;
      const saved = await api(path + (editingId ? '/' + editingId : ''), {
        method: editingId ? 'PUT' : 'POST',
        headers: editingId ? undefined : { 'Idempotency-Key': requestKey.current },
        body: { ...values, version: editor.version ?? 0 },
      });
      const clean = {
        fullName: values.fullName.trim(),
        identityKey: values.identityKey?.trim() || null,
        address: values.address?.trim() || null,
      };
      if (editingId) {
        listRef.current?.updateItems(items => items.map(p => p.projectCitizenId === editingId
          ? { ...p, ...clean, version: saved?.version ?? (p.version + 1) }
          : p));
      } else if (saved?.projectCitizenId) {
        listRef.current?.prependItem({
          projectCitizenId: saved.projectCitizenId,
          version: saved.version ?? 1,
          ...clean,
          editable: true,
          parcelCount: 0,
          completed: 0,
          rejectedStep: null,
        }, p => p.projectCitizenId);
      }
      setEditor(null);
    } catch (error) {
      if (error.status === 409) {
        throw new Error('Hồ sơ đã thay đổi hoặc mã người dân đã tồn tại. Đóng cửa sổ và kiểm tra lại danh sách.');
      }
      throw error;
    } finally {
      setSaving(false);
    }
  }
  return <Box title={director ? 'Tất cả người dân trong dự án' : 'Hồ sơ người dân tôi phụ trách'} icon="users" actions={!director &&
    <button type="button" className="primary" onClick={() => {
      requestKey.current = crypto.randomUUID();
      setEditor({});
    }}>Thêm người dân</button>}>
    <SearchField label="Tìm theo họ tên hoặc mã người dân" value={search} onChange={setSearch} />
    <List listRef={listRef} path={path + params({ search: term })} refresh={refresh} empty="Dự án chưa có người dân phù hợp.">
      {items => <Table label="Danh sách người dân trong dự án"
        head={director
          ? ['Họ và tên', 'Mã người dân', 'Địa chỉ', 'Nhân viên phụ trách', 'Bước hoàn thành', '']
          : ['Họ và tên', 'Mã người dân', 'Địa chỉ', 'Bước hoàn thành', '']}
        rows={items.map(person => {
          const progressCell = person.rejectedStep != null
            ? <div className="inline"><span>{person.completed + '/12'}</span><Badge tone="danger">{'Cưỡng chế · Bước ' + String(person.rejectedStep).padStart(2, '0')}</Badge></div>
            : person.completed + '/12';
          return director
            ? [person.projectCitizenId, person.fullName, person.identityKey, person.address, names[person.employeeId] || 'Thành viên dự án', progressCell, null]
            : [person.projectCitizenId, person.fullName, person.identityKey, person.address, progressCell,
              person.editable ? <button type="button" className="text-button" onClick={() => setEditor(person)}>Chi tiết</button> : null];
        })} />}
    </List>
    {editor && <Dialog title={editor.projectCitizenId ? 'Chi tiết người dân' : 'Thêm người dân'} onClose={() => setEditor(null)}>
      <ActionForm label="Lưu người dân" run={save}>
        <Field label="Họ và tên" name="fullName" defaultValue={editor.fullName ?? ''} required maxLength={200} />
        <Field label="Mã người dân nội bộ" name="identityKey" defaultValue={editor.identityKey ?? ''} maxLength={200} />
        <Field label="Địa chỉ" name="address" defaultValue={editor.address ?? ''} maxLength={2000} />
      </ActionForm>
      {editor.projectCitizenId && <div className="form-divider">
        <button type="button" className="danger-button" disabled={saving} onClick={() => {
          setRemoving(editor);
          setEditor(null);
        }}>Xóa khỏi dự án</button>
      </div>}
    </Dialog>}
    {removing && <Dialog title="Xóa người dân khỏi dự án" onClose={() => setRemoving(null)}>
      <p>Bạn muốn xóa {removing.fullName} khỏi danh sách đang theo dõi? Tiến độ hiện tại sẽ được tính lại. Lịch sử đã ghi được lưu để đối chiếu.</p>
      <ActionForm label="Xác nhận xóa khỏi dự án" variant="danger-button" run={async () => {
        try {
          const targetId = removing.projectCitizenId;
          await api(path + '/' + targetId + params({ version: removing.version }), { method: 'DELETE' });
          setRemoving(null);
          listRef.current?.removeItem(p => p.projectCitizenId === targetId);
        } catch (error) {
          if (error.status === 409 || error.status === 404) {
            throw new Error('Hồ sơ đã thay đổi. Đóng cửa sổ và kiểm tra lại danh sách.');
          }
          throw error;
        }
      }} />
    </Dialog>}
    {!director && <p className="muted">Bạn có thể sửa và xóa các hồ sơ mình đang phụ trách. Hồ sơ thêm mới được đưa vào phạm vi tiến độ 12 bước của bạn.</p>}
  </Box>;
}
