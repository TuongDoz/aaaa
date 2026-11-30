import React, { useEffect, useReducer, useRef, useState } from 'react';
import { api } from '../api/client.js';
import { ActionForm, Badge, Box, Dialog, Feedback, Field, List, Loading, Table, useDetail } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';

const fields = {
  fullName: 'Họ và tên', address: 'Địa chỉ', assignedEmployee: 'Nhân viên phụ trách',
  identityKey: 'Mã người dân nội bộ', locality: 'Địa bàn thửa',
  mapSheet: 'Tờ bản đồ', parcelNo: 'Số hiệu thửa đất', areaM2: 'Diện tích (m²)', landUse: 'Mục đích sử dụng', crops: 'Hoa màu', characteristics: 'Đặc điểm',
};
const statuses = {
  QUEUED: ['Đang chờ đọc', 'neutral'], PROCESSING: ['Đang đọc', 'info'], REVIEW: ['Chờ kiểm tra', 'warning'],
  CONFIRMING: ['Đang xác nhận', 'info'], CONFIRMED: ['Đã xác nhận', 'success'], FAILED: ['Có lỗi', 'danger'],
};
const issueMessages = {
  ALREADY_ASSIGNED: 'Người dân đang do nhân viên khác phụ trách.',
  IDENTITY_CONFLICT: 'Thông tin hồ sơ không khớp với mã người dân.',
  DUPLICATE_PARCEL: 'Thửa đất đã có trong hồ sơ.',
  DUPLICATE_ROW: 'Dòng hoặc thửa trùng với dòng khác trong lô.',
  ROW_ALREADY_CONFIRMED: 'Dòng này đã được xác nhận.',
  INVALID_AREA: 'Diện tích chưa hợp lệ.',
  MISSING_SOURCE: 'Dòng này thiếu vị trí nguồn.',
};
const pending = status => ['QUEUED', 'PROCESSING', 'CONFIRMING'].includes(status);
const issueLabel = code => issueMessages[code] ?? (code?.startsWith('MISSING_') ? 'Thiếu ' + (fields[code.slice(8)] ?? 'trường bắt buộc') : code);
const printable = value => typeof value === 'object' && value !== null ? Object.values(value).join(' · ') : value;

function ImportStatus({ status }) {
  const [label, tone] = statuses[status] ?? [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}

function RowDialog({ row, editable, stale, save, onClose }) {
  const presentFields = [...new Set([...Object.keys(row.rawData ?? {}), ...Object.keys(row.sourceLocator ?? {})])];
  return <Dialog title={row.draftData?.fullName || 'Chi tiết dòng trích xuất'} onClose={onClose}>
    {stale && <Feedback>Lô đã thay đổi. Đóng và mở lại dòng để xem phiên bản mới.</Feedback>}
    <h3>Nguồn trích xuất</h3>
    <Table label="Dữ liệu gốc và vị trí nguồn" head={['Trường', 'Giá trị gốc', 'Vị trí nguồn']} rows={presentFields.map(key =>
      [key, fields[key] ?? key, printable(row.rawData?.[key]), printable(row.sourceLocator?.[key])])} />
    {editable && !row.confirmed && <ActionForm label="Lưu chỉnh sửa" icon="check" run={save}>
      <div className="grid">{Object.entries(fields).map(([key, label]) =>
        <Field name={key} key={key} label={label} inputMode={key === 'areaM2' ? 'decimal' : undefined} defaultValue={row.draftData?.[key] ?? ''} />)}</div>
    </ActionForm>}
  </Dialog>;
}

function Batch({ id, onChanged }) {
  const [revision, reload] = useReducer(value => value + 1, 0);
  const [edit, setEdit] = useState(null);
  const [selected, setSelected] = useState([]);
  const [issues, setIssues] = useState(null);
  const previousStatus = useRef(null);
  const confirmAttempt = useRef(null);
  const path = '/imports/' + id;
  const { data, error, updating } = useDetail(path, revision);
  const processing = pending(data?.status);

  useEffect(() => {
    if (!processing || error) return undefined;
    const timer = setTimeout(reload, 1150);
    return () => clearTimeout(timer);
  }, [processing, revision, error]);

  useEffect(() => {
    if (!data) return;
    if (pending(previousStatus.current) && !pending(data.status)) onChanged();
    previousStatus.current = data.status;
  }, [data, onChanged]);

  useEffect(() => {
    setSelected([]);
    setIssues(null);
  }, [data?.revision]);

  function changed() { reload(); onChanged(); }
  if (error) return <Feedback retry={reload}>{error.message}</Feedback>;
  if (!data) return <Loading>Đang tải lô tài liệu…</Loading>;
  const editable = data.status === 'REVIEW' && !processing && !updating;
  const rowsVisible = data.status === 'REVIEW' || data.status === 'CONFIRMED';

  return <Box title="Dữ liệu đã trích xuất" icon="file" actions={<ImportStatus status={data.status} />}>
    {data.error && <Feedback>{issueLabel(printable(data.error))}</Feedback>}
    {processing && <Loading>Đang xử lý lô tài liệu…</Loading>}
    {editable && <p className="muted">Đối chiếu dữ liệu gốc, sửa các dòng cần thiết rồi chọn những dòng bạn muốn xác nhận.</p>}
    {editable && <p className="muted">Có thể xác nhận hồ sơ thiếu mã người dân hoặc thông tin thửa. Các trường còn thiếu sẽ hiển thị để đối chiếu sau.</p>}
    {rowsVisible && <List key={data.revision} path={path + '/rows'} refresh={revision} empty="Không có dòng nào trong lô này.">
      {items => <Table label="Dữ liệu đã trích xuất" head={['Chọn', 'Họ và tên', 'Địa chỉ', 'Nhân viên phụ trách', 'Tình trạng', '']} rows={items.map(row => [
        row.rowId,
        <label className="check-control"><input aria-label={'Chọn ' + (row.draftData?.fullName || row.rowId)} type="checkbox"
          disabled={!editable || row.confirmed} checked={selected.includes(row.rowId)}
          onChange={event => setSelected(values => event.target.checked ? [...values, row.rowId] : values.filter(value => value !== row.rowId))} /></label>,
        <div className="row-title"><strong>{row.draftData?.fullName || 'Chưa có họ tên'}</strong>
          <small>{[row.draftData?.identityKey || 'Thiếu mã người dân nội bộ', row.draftData?.parcelNo && ('Thửa ' + row.draftData.parcelNo)].filter(Boolean).join(' · ')}</small></div>,
        row.draftData?.address,
        row.draftData?.assignedEmployee,
        <Badge tone={row.confirmed ? 'success' : 'neutral'}>{row.confirmed ? 'Đã xác nhận' : 'Bản nháp'}</Badge>,
        <button type="button" className="text-button" onClick={() => setEdit({ row, revision: data.revision })}>{editable && !row.confirmed ? 'Kiểm tra và sửa' : 'Xem nguồn'}</button>,
      ])} />}
    </List>}
    {edit && <RowDialog row={edit.row} stale={edit.revision !== data.revision} editable={editable && edit.revision === data.revision} onClose={() => setEdit(null)} save={async values => {
      try {
        await api(path + '/rows/' + edit.row.rowId, { method: 'PATCH', body: { draftData: { ...edit.row.draftData, ...values }, revision: edit.revision } });
      } catch (error) {
        if (error.status === 409) {
          reload();
          throw new Error('Lô đã được cập nhật. Đóng và mở lại dòng để xem dữ liệu mới nhất.');
        }
        throw error;
      }
      setEdit(null); setIssues(null); changed();
    }} />}
    {editable && <div className="review-actions">
      <ActionForm label="Kiểm tra lỗi và trùng lặp" variant="secondary" icon="search" run={async () => {
        setIssues(await api(path + '/validate', { method: 'POST', body: { revision: data.revision } })); return false;
      }} />
      <ActionForm label={'Xác nhận ' + selected.length + ' dòng đã chọn'} disabled={!selected.length} icon="check" run={async () => {
        const selection = JSON.stringify([data.revision, [...selected].sort()]);
        if (confirmAttempt.current?.selection !== selection) {
          confirmAttempt.current = { selection, key: crypto.randomUUID() };
        }
        try {
          await api(path + '/confirm', { method: 'POST', headers: { 'Idempotency-Key': confirmAttempt.current.key },
            body: { revision: data.revision, confirmedRowIds: selected } });
        } catch (error) {
          if (error.status === 409) changed();
          throw error;
        }
        confirmAttempt.current = null;
        setSelected([]); setEdit(null); setIssues(null); changed(); return false;
      }} />
    </div>}
    {issues && (issues.issues?.length > 0
      ? <ul className="validation-list" aria-label="Kết quả kiểm tra">{issues.issues.map((issue, index) =>
        <li key={issue.rowId + '-' + index}>{issue.name || 'Dòng chưa có họ tên'} · {issueLabel(issue.code)}</li>)}</ul>
      : <Feedback tone="success">Không phát hiện lỗi trong các dòng được kiểm tra.</Feedback>)}
  </Box>;
}

export function AddFileDialog({ projectId, onClose, onChanged }) {
  const [batchId, setBatchId] = useState(null);
  const path = '/projects/' + projectId + '/imports';
  return <Dialog title="Add file" onClose={onClose}>
    <ActionForm reset className="upload-area" label="Đọc file Excel" icon="upload" run={async values => {
      const body = new FormData();
      body.set('file', values.file);
      const batch = await api(path, { method: 'POST', body, headers: { 'Idempotency-Key': crypto.randomUUID() } });
      setBatchId(batch.batchId);
      if (onChanged) onChanged();
      return 'Đã nhận tệp. Đang đọc dữ liệu Excel…';
    }}>
      <Field label="Chọn tệp Excel" name="file" type="file" accept=".xlsx,.docx" required
        hint="Hỗ trợ XLSX (DOCX) với các cột: Họ và tên, Địa chỉ, Nhân viên phụ trách." />
    </ActionForm>
    {batchId && <Batch key={batchId} id={batchId} onChanged={onChanged ?? (() => {})} />}
  </Dialog>;
}

export default function Imports({ projectId }) {
  const [id, setId] = useState(null);
  const [revision, reload] = useReducer(value => value + 1, 0);
  const uploadAttempt = useRef(null);
  const path = '/projects/' + projectId + '/imports';
  return <div className="page-stack">
    <Box title="Nhập tài liệu Word và Excel" icon="upload">
      <ActionForm reset className="upload-area" label="Tải lên và trích xuất" icon="upload" run={async values => {
        const body = new FormData();
        body.set('file', values.file);
        if (uploadAttempt.current?.file !== values.file || uploadAttempt.current?.projectId !== projectId) {
          uploadAttempt.current = { file: values.file, projectId, key: crypto.randomUUID() };
        }
        const batch = await api(path, { method: 'POST', body, headers: { 'Idempotency-Key': uploadAttempt.current.key } });
        uploadAttempt.current = null;
        setId(batch.batchId); reload(); return 'Đã nhận tệp. Lô đang được xử lý.';
      }}>
        <Field label="Tệp Word hoặc Excel" name="file" type="file" accept=".docx,.xlsx" required hint="Hỗ trợ DOCX, XLSX. Dung lượng tối đa 8 MB." />
      </ActionForm>
    </Box>
    {id && <Batch key={id} id={id} onChanged={reload} />}
    <Box title="Lịch sử các lô nhập" icon="file">
      <List path={path} refresh={revision} empty="Chưa có lô nhập nào của bạn trong dự án này.">
        {items => <Table label="Các lô nhập" head={['Tên tệp', 'Trạng thái', '']} rows={items.map(batch => [
          batch.batchId, <strong>{batch.originalName}</strong>, <ImportStatus status={batch.status} />,
          <button type="button" aria-pressed={id === batch.batchId} className="text-button" onClick={() => setId(batch.batchId)}>
            Mở lô <Icon name="chevron" size={16} /></button>,
        ])} />}
      </List>
    </Box>
  </div>;
}
