import React, { useEffect, useReducer, useRef, useState } from 'react';
import { api, current } from '../api/client.js';
import { ActionForm, Badge, Box, Dialog, Feedback, Field, List, Loading, Segments, Table, useDetail } from '../components/ui.jsx';
import { Icon } from '../components/icons.jsx';

const fields = {
  fullName: 'Họ và tên', address: 'Địa chỉ', assignedEmployee: 'Nhân viên phụ trách',
  identityKey: 'Mã người dân nội bộ', projectName: 'Dự án thực hiện', processingStatus: 'Trạng thái xử lý',
  locality: 'Địa bàn thửa', mapSheet: 'Tờ bản đồ', parcelNo: 'Số hiệu thửa đất', areaM2: 'Diện tích (m²)',
  totalAreaM2: 'Tổng diện tích thửa (m²)', remainingAreaM2: 'Diện tích còn lại (m²)',
  landUse: 'Mục đích / Loại đất', crops: 'Hoa màu / Tài sản', characteristics: 'Đặc điểm / Văn bản',
};
const mappingTargets = [
  ['fullName', 'Họ và tên chủ sử dụng'],
  ['parcelNo', 'Số thửa đất'],
  ['mapSheet', 'Tờ bản đồ / Trích đo'],
  ['areaM2', 'Diện tích dự kiến thu hồi (m²)'],
  ['totalAreaM2', 'Tổng diện tích thửa (m²)'],
  ['remainingAreaM2', 'Diện tích còn lại (m²)'],
  ['landUse', 'Loại đất / Mục đích'],
  ['address', 'Địa chỉ (thôn/xóm)'],
  ['locality', 'Địa bàn'],
  ['characteristics', 'Ghi chú / Văn bản'],
  ['crops', 'Hoa màu / Kiểm đếm'],
  ['identityKey', 'Mã hồ sơ / Mã dân'],
];
const profileOptions = [
  ['AUTO', 'Tự động nhận diện'],
  ['PARCEL_SURVEY', 'Bảng thống kê thửa đất / trích đo'],
  ['OWNER_SUMMARY', 'Bảng tổng hợp theo chủ sử dụng'],
  ['ASSET_INVENTORY', 'Danh sách kiểm đếm tài sản, hoa màu'],
  ['WORKING_MINUTE', 'Biên bản làm việc / rà soát quy chủ'],
  ['GENERIC_TABLE', 'Bảng dữ liệu chung'],
];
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
  NOT_FOUND: 'Không tìm thấy đủ dữ liệu trong tài liệu gốc.',
  INVALID_FORMAT: 'Dữ liệu sai định dạng (không tự ý định dạng lại).',
  UNREADABLE: 'Không đọc được hoặc không nhận dạng được dữ liệu.',
  CHAR_MISMATCH: 'Sai lệch ít nhất 1 ký tự so với bản gốc.',
  AI_UNAVAILABLE: 'Chưa gọi được Gemini API để bóc tách dữ liệu.',
};
const warningBadges = {
  PUBLIC_LAND: ['Đất công / UBND xã', 'info'],
  PARENT_CHILD_INHERITED: ['Kế thừa cha–con', 'neutral'],
  CO_OWNER_SPLIT: ['Tách đồng sử dụng', 'warning'],
  NEGATIVE_AREA: ['Diện tích âm', 'danger'],
  AREA_EXCEEDS_TOTAL: ['DT thu hồi > Tổng DT', 'warning'],
  POSSIBLE_ROW_SHIFT: ['Nghi lệch dòng gốc', 'danger'],
  NOT_FOUND: ['Không tìm thấy dữ liệu', 'danger'],
  INVALID_FORMAT: ['Sai định dạng', 'danger'],
  UNREADABLE: ['Không đọc được', 'danger'],
  CHAR_MISMATCH: ['Sai lệch ký tự (≥1 chữ)', 'danger'],
  AI_UNAVAILABLE: ['Chưa gọi được Gemini AI', 'warning'],
};
const STRICT_ERROR_CODES = new Set(['NOT_FOUND', 'INVALID_FORMAT', 'UNREADABLE', 'CHAR_MISMATCH', 'AI_UNAVAILABLE']);
const PRESET_PREFIX = 'ptqd:import-preset:';
const pending = status => ['QUEUED', 'PROCESSING', 'CONFIRMING'].includes(status);
const issueLabel = code => issueMessages[code] ?? (code?.startsWith('MISSING_') ? 'Thiếu ' + (fields[code.slice(8)] ?? 'trường bắt buộc') : code);
const printable = value => typeof value === 'object' && value !== null ? Object.values(value).join(' · ') : value;

function defaultOptions() {
  return {
    decodeTcvn3: null,
    inheritParentChild: true,
    splitCoOwnersPlus: false,
    publicLandPolicy: 'KEEP',
    groupMultiParcelOwners: true,
    excludeProjectPortfolio: true,
    sheets: [],
  };
}

function sheetSignature(sheet) {
  return (sheet.columns ?? []).map(c => c.label.trim().toLowerCase()).filter(Boolean).join('|');
}

function loadPreset(sig) {
  if (!sig) return null;
  try {
    const raw = localStorage.getItem(PRESET_PREFIX + sig);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function savePreset(sig, sheetCfg, globalOpts) {
  if (!sig) return;
  try {
    localStorage.setItem(PRESET_PREFIX + sig, JSON.stringify({
      profile: sheetCfg.profile,
      headerRowIndex: sheetCfg.headerRowIndex,
      decodeTcvn3: sheetCfg.decodeTcvn3,
      columnMap: sheetCfg.columnMap,
      inheritParentChild: globalOpts.inheritParentChild,
      splitCoOwnersPlus: globalOpts.splitCoOwnersPlus,
      publicLandPolicy: globalOpts.publicLandPolicy,
      groupMultiParcelOwners: globalOpts.groupMultiParcelOwners,
    }));
  } catch { /* ignore storage quota */ }
}

function rowWarnings(row) {
  const raw = row?.draftData?._warnings ?? '';
  return String(raw).split(',').map(s => s.trim()).filter(Boolean);
}

function WarningBadges({ codes }) {
  if (!codes?.length) return null;
  return <div className="badge-row">
    {codes.map(code => {
      const [label, tone] = warningBadges[code] ?? [code, 'neutral'];
      return <Badge key={code} tone={tone}>{label}</Badge>;
    })}
  </div>;
}

function ImportStatus({ status }) {
  const [label, tone] = statuses[status] ?? [status, 'neutral'];
  return <Badge tone={tone}>{label}</Badge>;
}

function formatParcelAndSheet(draft) {
  if (draft?.parcelNo && draft?.mapSheet) return `Thửa ${draft.parcelNo}, tờ bản đồ ${draft.mapSheet}`;
  if (draft?.parcelNo) return `Thửa ${draft.parcelNo}`;
  return draft?.parcelAndSheet || '';
}

function parseParcelAndSheet(text, fallback) {
  const value = text.trim();
  const match = value.match(/^thửa\s+(.+?)\s*,\s*tờ(?:\s+bản\s+đồ)?\s+(\S+)$/iu);
  if (match) return { parcelNo: match[1].trim(), mapSheet: match[2].trim(), parcelAndSheet: value };
  return { parcelNo: fallback?.parcelNo ?? '', mapSheet: fallback?.mapSheet ?? '', parcelAndSheet: value };
}

function normalizeAreaInput(text) {
  const raw = text.trim().replace(/\s*m[²2]\s*$/iu, '').trim();
  if (!raw) return '';
  if (raw.includes(',')) return raw.replaceAll('.', '').replace(',', '.');
  if (/^-?\d{1,3}(\.\d{3})+$/.test(raw)) return raw.replaceAll('.', '');
  return raw;
}

function autoIdentityKey(row) {
  return row.draftData?.identityKey || ('HS-' + row.rowId.slice(0, 8).toUpperCase());
}

function rowMissingFields(row) {
  const draft = row.draftData ?? {};
  const missing = [];
  if (!String(autoIdentityKey(row)).trim()) missing.push('Mã hồ sơ');
  if (!String(draft.fullName ?? '').trim()) missing.push('Họ tên chủ sử dụng đất');
  if (!String(draft.parcelNo ?? '').trim() || !String(draft.mapSheet ?? '').trim()) missing.push('Số thửa / Tờ bản đồ');
  const area = String(draft.areaM2 ?? '').trim();
  if (!area || Number.isNaN(Number(area)) || Number(area) < 0) missing.push('Diện tích dự kiến thu hồi');
  return missing;
}

function rowHasStrictErrors(row) {
  if (row?.confirmed) return false;
  if (rowMissingFields(row).length > 0) return true;
  return rowWarnings(row).some(code => STRICT_ERROR_CODES.has(code));
}

function rowIssueSummary(row) {
  const details = String(row?.draftData?._issueDetails ?? '').trim();
  if (details) return details;
  const missing = rowMissingFields(row);
  if (missing.length) return 'Thiếu: ' + missing.join(', ');
  return '';
}

function rawSourcePairs(rawData) {
  if (!rawData || typeof rawData !== 'object') return [];
  const pairs = [];
  for (let c = 1; ; c++) {
    const key = 'column' + c;
    if (!(key in rawData)) break;
    const val = String(rawData[key] ?? '').trim();
    const hdr = String(rawData[key + 'Header'] ?? '').trim();
    if (val) pairs.push([hdr || `Cột ${c}`, val]);
  }
  return pairs;
}

async function fetchAllBatchRows(batchPath) {
  const all = [];
  for (let page = 0; ; page++) {
    const res = await api(`${batchPath}/rows?page=${page}&size=200`);
    all.push(...(res.items ?? []));
    if (!res.items?.length || all.length >= (res.total ?? 0)) break;
  }
  return all;
}

function findDuplicateGroups(rows) {
  const unconfirmed = rows.filter(row => !row.confirmed);
  const bySignature = new Map();
  for (const row of unconfirmed) {
    const draft = row.draftData ?? {};
    const name = String(draft.fullName ?? '').trim().toLowerCase();
    const parcel = String(draft.parcelNo ?? '').trim().toLowerCase();
    const sheet = String(draft.mapSheet ?? '').trim().toLowerCase();
    const key = parcel && sheet ? `${name}|${parcel}|${sheet}` : `name:${name}`;
    if (!name && !(parcel && sheet)) continue;
    const list = bySignature.get(key) ?? [];
    list.push(row);
    bySignature.set(key, list);
  }
  const groups = [];
  for (const list of bySignature.values()) {
    if (list.length > 1) {
      const sample = list[0].draftData ?? {};
      groups.push({
        key: list.map(r => r.rowId).join('-'),
        label: [sample.fullName || 'Chưa có họ tên', formatParcelAndSheet(sample)].filter(Boolean).join(' · '),
        rows: list,
      });
    }
  }
  return groups;
}

function RowDialog({ row, editable, stale, project, user, save, onClose }) {
  const actorId = user?.accountId ?? current()?.accountId;
  const { data: projectPage } = useDetail('/projects?size=200');
  const createdProjects = (projectPage?.items ?? []).filter(item => item.createdBy === actorId || item.id === project?.id);
  if (!projectPage && project && !createdProjects.some(item => item.id === project.id)) createdProjects.push(project);

  const generatedCode = autoIdentityKey(row);
  const initialProjectName = createdProjects.some(item => item.name === row.draftData?.projectName)
    ? row.draftData.projectName
    : (project?.name ?? createdProjects[0]?.name ?? '');

  const [values, setValues] = useState(() => ({
    identityKey: generatedCode,
    fullName: row.draftData?.fullName ?? '',
    projectName: initialProjectName,
    parcelAndSheet: formatParcelAndSheet(row.draftData),
    areaM2: row.draftData?.areaM2 ?? '',
    landUse: row.draftData?.landUse ?? '',
    address: row.draftData?.address ?? '',
    locality: row.draftData?.locality ?? '',
    crops: row.draftData?.crops ?? '',
    characteristics: row.draftData?.characteristics ?? '',
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const canEdit = editable && !row.confirmed;

  useEffect(() => {
    if (!projectPage) return;
    setValues(prev => {
      if (createdProjects.some(item => item.name === prev.projectName)) return prev;
      const matched = createdProjects.find(item => item.name === row.draftData?.projectName)?.name
        ?? (project?.name ?? createdProjects[0]?.name ?? '');
      return { ...prev, projectName: matched };
    });
  }, [projectPage, actorId]);

  const detailFields = [
    ['identityKey', 'Mã hồ sơ'],
    ['fullName', 'Họ tên chủ sử dụng đất'],
    ['projectName', 'Dự án thực hiện'],
    ['parcelAndSheet', 'Số thửa / Tờ bản đồ'],
    ['areaM2', 'Diện tích dự kiến thu hồi'],
    ['landUse', 'Loại đất / Mục đích'],
    ['address', 'Địa chỉ'],
    ['locality', 'Địa bàn / Thôn'],
    ['crops', 'Hoa màu / Tài sản'],
    ['characteristics', 'Văn bản / Nguồn công khai'],
  ];

  async function handleSubmit(event) {
    event.preventDefault();
    if (!canEdit || busy) return;
    setBusy(true);
    setError(null);
    try {
      const parcel = parseParcelAndSheet(values.parcelAndSheet, row.draftData);
      const areaM2 = normalizeAreaInput(values.areaM2);
      const hasValidArea = !areaM2 || (!Number.isNaN(Number(areaM2)) && Number(areaM2) >= 0);
      const missingCore = !values.fullName.trim() || !parcel.parcelNo || !parcel.mapSheet || !areaM2;
      const filteredWarnings = rowWarnings(row).filter(w => {
        if (w === 'NEGATIVE_AREA' && areaM2 && Number(areaM2) >= 0) return false;
        if (w === 'POSSIBLE_ROW_SHIFT' && parcel.parcelNo && values.fullName.trim()) return false;
        if (w === 'INVALID_FORMAT' && hasValidArea) return false;
        if (w === 'NOT_FOUND' && !missingCore) return false;
        if (w === 'CHAR_MISMATCH' || w === 'UNREADABLE' || w === 'AI_UNAVAILABLE') return false;
        return true;
      });
      await save({
        identityKey: generatedCode,
        fullName: values.fullName.trim(),
        projectName: values.projectName,
        parcelNo: parcel.parcelNo,
        mapSheet: parcel.mapSheet,
        parcelAndSheet: parcel.parcelAndSheet,
        areaM2,
        landUse: values.landUse.trim(),
        address: values.address.trim(),
        locality: values.locality.trim(),
        crops: values.crops.trim(),
        characteristics: values.characteristics.trim(),
        _warnings: filteredWarnings.join(','),
        _issueDetails: '',
      });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  const sourcePairs = rawSourcePairs(row.rawData);
  const issueDetails = row.draftData?._issueDetails;

  return <Dialog title={row.draftData?.fullName || 'Chi tiết người dân'} onClose={onClose}>
    {stale && <Feedback>Lô đã thay đổi. Đóng và mở lại dòng để xem phiên bản mới.</Feedback>}
    <WarningBadges codes={rowWarnings(row)} />
    {issueDetails && <Feedback tone="error">{issueDetails}</Feedback>}
    {sourcePairs.length > 0 && <div className="detail-block">
      <strong>Dữ liệu gốc trong tài liệu</strong>
      <div className="raw-source-list">
        {sourcePairs.map(([label, val], idx) => <div key={idx}><small><strong>{label}:</strong> {val}</small></div>)}
      </div>
    </div>}
    {(row.draftData?.totalAreaM2 || row.draftData?.remainingAreaM2) && <div className="detail-block">
      <small>
        {row.draftData?.totalAreaM2 && `Tổng diện tích thửa: ${row.draftData.totalAreaM2} m²`}
        {row.draftData?.totalAreaM2 && row.draftData?.remainingAreaM2 ? ' · ' : ''}
        {row.draftData?.remainingAreaM2 && `Diện tích còn lại: ${row.draftData.remainingAreaM2} m²`}
      </small>
    </div>}
    <form className="detail-edit-form" onSubmit={handleSubmit}>
      <div className="table-scroll">
        <table className="detail-edit-table" aria-label="Chi tiết người dân">
          <thead><tr><th scope="col">Trường</th><th scope="col">Thông tin</th></tr></thead>
          <tbody>
            {detailFields.map(([key, label]) => <tr key={key}>
              <td><label htmlFor={'row-field-' + key}>{label}</label></td>
              <td>
                {key === 'projectName' ? (
                  <select id="row-field-projectName" aria-label={label}
                    disabled={!canEdit || busy || !createdProjects.length}
                    value={values.projectName}
                    onChange={event => setValues(prev => ({ ...prev, projectName: event.target.value }))}>
                    {createdProjects.length
                      ? createdProjects.map(item => <option key={item.id} value={item.name}>{item.name}</option>)
                      : <option value="">{projectPage ? 'Chưa có dự án do bạn tạo' : 'Đang tải dự án…'}</option>}
                  </select>
                ) : (
                  <input id={'row-field-' + key} type="text"
                    readOnly={key === 'identityKey' || !canEdit}
                    disabled={key === 'identityKey' || busy}
                    aria-label={label}
                    inputMode={key === 'areaM2' ? 'decimal' : undefined}
                    value={values[key]}
                    onChange={event => setValues(prev => ({ ...prev, [key]: event.target.value }))} />
                )}
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>
      {error && <Feedback>{error}</Feedback>}
      {canEdit ? <div className="review-actions">
        <button type="submit" className="primary" disabled={busy}>
          <Icon name="check" size={18} />{busy ? 'Đang lưu…' : 'Lưu'}
        </button>
        <button type="button" onClick={onClose} disabled={busy}>Hủy</button>
      </div> : <div className="review-actions">
        <button type="button" onClick={onClose}>Đóng</button>
      </div>}
    </form>
  </Dialog>;
}

function Batch({ id, onChanged, project, user }) {
  const [revision, reload] = useReducer(value => value + 1, 0);
  const [localRevision, setLocalRevision] = useState(null);
  const [edit, setEdit] = useState(null);
  const [selected, setSelected] = useState([]);
  const [checkResult, setCheckResult] = useState(null);
  const [allRows, setAllRows] = useState([]);
  const [rowFilter, setRowFilter] = useState('ALL');
  const [mergingKey, setMergingKey] = useState(null);
  const [mergeError, setMergeError] = useState(null);
  const previousStatus = useRef(null);
  const confirmAttempt = useRef(null);
  const rowListRef = useRef(null);
  const path = '/imports/' + id;
  const { data, error, updating } = useDetail(path, revision);
  const currentRevision = Math.max(data?.revision ?? 0, localRevision ?? 0);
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
    setCheckResult(null);
    setLocalRevision(null);
  }, [data?.revision]);

  useEffect(() => {
    if (!data || !['REVIEW', 'CONFIRMED'].includes(data.status)) return;
    let active = true;
    fetchAllBatchRows(path).then(rows => { if (active) setAllRows(rows); }).catch(() => {});
    return () => { active = false; };
  }, [path, data?.status, data?.revision, revision]);

  function changed() { reload(); onChanged(); }
  if (error) return <Feedback retry={reload}>{error.message}</Feedback>;
  if (!data) return <Loading>Đang tải lô tài liệu…</Loading>;
  const editable = data.status === 'REVIEW' && !processing && !updating;
  const rowsVisible = data.status === 'REVIEW' || data.status === 'CONFIRMED';

  async function runDuplicateAndCompletenessCheck() {
    const rows = await fetchAllBatchRows(path);
    setAllRows(rows);
    const unconfirmed = rows.filter(row => !row.confirmed);
    const missingRows = unconfirmed.filter(row => rowMissingFields(row).length > 0);
    const duplicateGroups = findDuplicateGroups(rows);
    const backendValidation = await api(path + '/validate', { method: 'POST', body: { revision: currentRevision } });
    setCheckResult({
      totalChecked: unconfirmed.length,
      missingCount: missingRows.length,
      duplicateGroups,
      issues: backendValidation.issues ?? [],
    });
    return false;
  }

  async function mergeGroup(group) {
    setMergingKey(group.key);
    setMergeError(null);
    try {
      const merged = await api(path + '/merge', {
        method: 'POST',
        body: { revision: currentRevision, rowIds: group.rows.map(row => row.rowId) },
      });
      setCheckResult(null);
      if (merged?.revision != null) setLocalRevision(merged.revision);
      const removedIds = new Set(group.rows.slice(1).map(r => r.rowId));
      rowListRef.current?.removeItem(r => removedIds.has(r.rowId));
      setAllRows(prev => prev.filter(r => !removedIds.has(r.rowId)));
      const refreshedRows = await fetchAllBatchRows(path);
      setAllRows(refreshedRows);
      const byId = new Map(refreshedRows.map(r => [r.rowId, r]));
      rowListRef.current?.updateItems(items => items.map(r => byId.get(r.rowId) ?? r));
    } catch (err) {
      if (err.status === 409) reload();
      setMergeError(err.message);
    } finally {
      setMergingKey(null);
    }
  }

  const missingCount = allRows.filter(row => rowHasStrictErrors(row)).length;
  const warningCount = allRows.filter(row => rowWarnings(row).length > 0).length;
  const publicCount = allRows.filter(row => row.draftData?._publicLand === 'true').length;

  function renderRowsTable(items) {
    const sourceRows = allRows.length ? allRows : items;
    const allSelectableIds = sourceRows.filter(row => !row.confirmed).map(row => row.rowId);
    const allSelected = allSelectableIds.length > 0 && allSelectableIds.every(rowId => selected.includes(rowId));
    const byId = new Map(items.map(r => [r.rowId, r]));
    return <Table label="Dữ liệu đã trích xuất"
      rowClassName={rowId => {
        const row = byId.get(rowId);
        return row && rowHasStrictErrors(row) ? 'row-incomplete' : undefined;
      }}
      head={[
        <label className="check-control"><input aria-label="Chọn tất cả" type="checkbox"
          disabled={!editable || !allSelectableIds.length} checked={allSelected}
          onChange={async event => {
            const checked = event.target.checked;
            const latestRows = allRows.length ? allRows : await fetchAllBatchRows(path);
            if (!allRows.length) setAllRows(latestRows);
            const targetIds = latestRows.filter(row => !row.confirmed).map(row => row.rowId);
            setSelected(checked ? targetIds : []);
          }} /> Chọn</label>,
        'Họ và tên', 'Số thửa / Tờ bản đồ', 'Diện tích dự kiến thu hồi', 'Văn bản / Nguồn công khai', '',
      ]} rows={items.map(row => {
        const issueSummary = rowIssueSummary(row);
        return [
          row.rowId,
          <label className="check-control"><input aria-label={'Chọn ' + (row.draftData?.fullName || row.rowId)} type="checkbox"
            disabled={!editable || row.confirmed} checked={selected.includes(row.rowId)}
            onChange={event => setSelected(values => event.target.checked ? [...values, row.rowId] : values.filter(value => value !== row.rowId))} /></label>,
          <div className="row-title">
            <strong>{row.draftData?.fullName || 'Chưa có họ tên'}</strong>
            <small>{[autoIdentityKey(row), row.draftData?.locality || row.draftData?.address, row.draftData?.landUse].filter(Boolean).join(' · ')}</small>
            <WarningBadges codes={rowWarnings(row)} />
            {issueSummary && <small className="row-issue-detail">{issueSummary}</small>}
          </div>,
          formatParcelAndSheet(row.draftData) || null,
          row.draftData?.areaM2 ? (Number.isNaN(Number(row.draftData.areaM2)) ? row.draftData.areaM2 : row.draftData.areaM2 + ' m²') : null,
          row.draftData?.characteristics || '',
          <button type="button" className="text-button" onClick={() => setEdit({ row, revision: currentRevision })}>{editable && !row.confirmed ? 'Sửa' : 'Xem chi tiết'}</button>,
        ];
      })} />;
  }

  const filteredItems = rowFilter === 'MISSING'
    ? allRows.filter(row => rowHasStrictErrors(row))
    : rowFilter === 'WARNINGS'
      ? allRows.filter(row => rowWarnings(row).length > 0)
      : rowFilter === 'PUBLIC'
        ? allRows.filter(row => row.draftData?._publicLand === 'true')
        : null;

  return <Box title="Dữ liệu đã trích xuất" icon="file" actions={<ImportStatus status={data.status} />}>
    {data.error && <Feedback>{issueLabel(printable(data.error))}</Feedback>}
    {processing && <Loading>Đang xử lý lô tài liệu…</Loading>}
    {editable && <p className="muted">Đối chiếu dữ liệu, sửa các dòng cần thiết rồi chọn những dòng bạn muốn xác nhận.</p>}
    {rowsVisible && allRows.length > 0 && (missingCount > 0 || warningCount > 0 || publicCount > 0) && (
      <Segments label="Lọc dòng trích xuất" active={rowFilter} onChange={setRowFilter} items={[
        ['ALL', `Tất cả (${allRows.length})`],
        ...(missingCount > 0 ? [['MISSING', `Lỗi đọc / thiếu / sai định dạng (${missingCount})`]] : []),
        ...(warningCount > 0 ? [['WARNINGS', `Có cảnh báo (${warningCount})`]] : []),
        ...(publicCount > 0 ? [['PUBLIC', `Đất công (${publicCount})`]] : []),
      ]} />
    )}
    {rowsVisible && (filteredItems
      ? (filteredItems.length ? renderRowsTable(filteredItems) : <p className="muted">Không có dòng nào khớp bộ lọc này.</p>)
      : <List listRef={rowListRef} path={path + '/rows'} refresh={revision} empty="Không có dòng nào trong lô này.">
          {items => renderRowsTable(items)}
        </List>)}
    {edit && <RowDialog row={edit.row} stale={edit.revision !== currentRevision} editable={editable && edit.revision === currentRevision} project={project} user={user} onClose={() => setEdit(null)} save={async values => {
      let updated;
      try {
        updated = await api(path + '/rows/' + edit.row.rowId, { method: 'PATCH', body: { draftData: { ...edit.row.draftData, ...values }, revision: edit.revision } });
      } catch (error) {
        if (error.status === 409) {
          reload();
          throw new Error('Lô đã được cập nhật. Đóng và mở lại dòng để xem dữ liệu mới nhất.');
        }
        throw error;
      }
      const nextDraft = updated?.draftData ?? { ...edit.row.draftData, ...values };
      const targetId = edit.row.rowId;
      if (updated?.revision != null) setLocalRevision(updated.revision);
      rowListRef.current?.updateItems(items => items.map(r => r.rowId === targetId
        ? { ...r, draftData: nextDraft, validation: updated?.validation ?? [] }
        : r));
      setAllRows(prev => prev.map(r => r.rowId === targetId
        ? { ...r, draftData: nextDraft, validation: updated?.validation ?? [] }
        : r));
      setEdit(null); setCheckResult(null);
    }} />}
    {editable && <div className="review-actions">
      <ActionForm label="Kiểm tra trùng lặp" variant="secondary" icon="search" run={runDuplicateAndCompletenessCheck} />
      <ActionForm label={'Xác nhận ' + selected.length + ' dòng đã chọn'} disabled={!selected.length} icon="check" run={async () => {
        const selection = JSON.stringify([currentRevision, [...selected].sort()]);
        if (confirmAttempt.current?.selection !== selection) {
          confirmAttempt.current = { selection, key: crypto.randomUUID() };
        }
        try {
          await api(path + '/confirm', { method: 'POST', headers: { 'Idempotency-Key': confirmAttempt.current.key },
            body: { revision: currentRevision, confirmedRowIds: selected } });
        } catch (error) {
          if (error.status === 409) changed();
          throw error;
        }
        confirmAttempt.current = null;
        setSelected([]); setEdit(null); setCheckResult(null); changed(); return false;
      }} />
    </div>}
    {mergeError && <Feedback>{mergeError}</Feedback>}
    {checkResult && <div className="page-stack">
      {checkResult.missingCount > 0 ? (
        <Feedback tone="error">{`Phát hiện ${checkResult.missingCount} / ${checkResult.totalChecked} dòng còn thiếu thông tin.`}</Feedback>
      ) : (!checkResult.duplicateGroups.length && !checkResult.issues.length) ? (
        <Feedback tone="success">{`Tất cả ${checkResult.totalChecked} dòng đều đầy đủ thông tin và không bị trùng lặp.`}</Feedback>
      ) : null}
      {checkResult.duplicateGroups.length > 0 && <div className="page-stack" aria-label="Danh sách trùng lặp">
        <strong>Danh sách trùng lặp ({checkResult.duplicateGroups.length} nhóm)</strong>
        {checkResult.duplicateGroups.map(group => <div className="duplicate-group" key={group.key}>
          <div>
            <strong>{group.label}</strong>
            <div><small>{group.rows.map(r => autoIdentityKey(r)).join(', ')} ({group.rows.length} dòng trùng)</small></div>
          </div>
          <button type="button" className="primary" disabled={mergingKey === group.key} onClick={() => mergeGroup(group)}>
            {mergingKey === group.key ? 'Đang hợp…' : 'Hợp'}
          </button>
        </div>)}
      </div>}
      {checkResult.issues.length > 0 && <ul className="validation-list" aria-label="Kết quả kiểm tra">
        {checkResult.issues.map((issue, index) =>
          <li key={issue.rowId + '-' + index}>{issue.name || 'Dòng chưa có họ tên'} · {issueLabel(issue.code)}</li>)}
      </ul>}
    </div>}
  </Box>;
}

function InspectWizard({ inspection, options, busy, presetNotice, onChangeOptions, onSavePreset }) {
  const sheets = inspection?.sheets ?? [];
  const [activeIdx, setActiveIdx] = useState(0);
  const currentSheet = sheets[activeIdx] ?? sheets[0];
  if (!currentSheet) return null;

  const sheetCfg = options.sheets.find(s => s.sheetIndex === currentSheet.sheetIndex) ?? {
    sheetIndex: currentSheet.sheetIndex,
    sheetName: currentSheet.sheetName,
    selected: currentSheet.recommendedSelected,
    profile: 'AUTO',
    headerRowIndex: currentSheet.headerRowIndex,
    decodeTcvn3: currentSheet.tcvn3Detected,
    columnMap: { ...currentSheet.mapping },
  };

  function updateSheet(patch) {
    const nextSheet = { ...sheetCfg, ...patch };
    const others = options.sheets.filter(s => s.sheetIndex !== currentSheet.sheetIndex);
    onChangeOptions({ ...options, sheets: [...others, nextSheet] });
  }

  function updateColMapping(fieldKey, colValue) {
    const nextMap = { ...(sheetCfg.columnMap ?? currentSheet.mapping ?? {}) };
    if (colValue === '') {
      nextMap[fieldKey] = -1;
    } else {
      nextMap[fieldKey] = Number(colValue);
    }
    updateSheet({ columnMap: nextMap });
  }

  const effectiveSelected = sheetCfg.selected ?? currentSheet.recommendedSelected;
  const effectiveDecodeTcvn3 = sheetCfg.decodeTcvn3 ?? currentSheet.tcvn3Detected;
  const hasAnySelectedSheet = sheets.some(s => {
    const cfg = options.sheets.find(c => c.sheetIndex === s.sheetIndex);
    return cfg?.selected ?? s.recommendedSelected;
  });

  return <div className="inspect-panel" aria-label="Xem trước và ánh xạ cột">
    <div className="inspect-sheet-head">
      <div>
        <strong>Phân tích cấu trúc tệp ({inspection.fileType})</strong>
        <div><small>Phát hiện {sheets.length} bảng/sheet. Điều chỉnh ánh xạ nếu cần trước khi tải lên trích xuất.</small></div>
      </div>
      {busy && <span className="muted"><span className="spinner" aria-hidden="true" /> Đang cập nhật xem trước…</span>}
    </div>
    {presetNotice && <Feedback tone="success">{presetNotice}</Feedback>}
    {!hasAnySelectedSheet && <Feedback>Không có bảng/sheet nào đang được chọn để nhập danh sách người dân (ví dụ: bảng danh mục dự án hoặc bảng tổng hợp). Bạn có thể tích chọn bảng bên dưới nếu muốn nhập thủ công.</Feedback>}

    <div className="inspect-options">
      <label className="check-control">
        <input type="checkbox" checked={options.inheritParentChild}
          onChange={e => onChangeOptions({ ...options, inheritParentChild: e.target.checked })} />
        Kế thừa dòng cha–con (đồng sử dụng / nhiều thửa)
      </label>
      <label className="check-control">
        <input type="checkbox" checked={options.groupMultiParcelOwners}
          onChange={e => onChangeOptions({ ...options, groupMultiParcelOwners: e.target.checked })} />
        Gom nhiều thửa của cùng chủ sử dụng vào 1 hồ sơ
      </label>
      <label className="check-control">
        <input type="checkbox" checked={options.splitCoOwnersPlus}
          onChange={e => onChangeOptions({ ...options, splitCoOwnersPlus: e.target.checked })} />
        Tách chủ đồng sử dụng nối bằng dấu &ldquo;+&rdquo;
      </label>
      <label className="field">
        <span>Thửa đất công (UBND xã / DGT / DTL)</span>
        <select value={options.publicLandPolicy}
          onChange={e => onChangeOptions({ ...options, publicLandPolicy: e.target.value })}>
          <option value="KEEP">Giữ lại và gắn nhãn để soát</option>
          <option value="SKIP">Tự động bỏ qua khi trích xuất</option>
        </select>
      </label>
    </div>

    {sheets.length > 1 && <Segments label="Chọn bảng để cấu hình" active={String(currentSheet.sheetIndex)}
      onChange={val => setActiveIdx(sheets.findIndex(s => String(s.sheetIndex) === val))}
      items={sheets.map(s => [String(s.sheetIndex), `${s.sheetName} (${s.stats.totalCandidateRows})`])} />}

    <div className="inspect-sheet">
      <div className="inspect-sheet-head">
        <label className="check-control">
          <input type="checkbox" checked={effectiveSelected}
            onChange={e => updateSheet({ selected: e.target.checked })} />
          <strong>Nhập bảng &ldquo;{currentSheet.sheetName}&rdquo;</strong>
          <Badge tone={effectiveSelected ? 'success' : 'neutral'}>{currentSheet.profileLabel}</Badge>
        </label>
        <div className="inline">
          <label className="check-control">
            <input type="checkbox" checked={effectiveDecodeTcvn3}
              onChange={e => updateSheet({ decodeTcvn3: e.target.checked })} />
            Chuyển mã TCVN3 → Unicode {currentSheet.tcvn3Detected ? '(tự phát hiện)' : ''}
          </label>
          <button type="button" onClick={() => onSavePreset(currentSheet, sheetCfg)}>Lưu mẫu ánh xạ</button>
        </div>
      </div>

      {currentSheet.sheetWarnings?.length > 0 && <ul className="validation-list">
        {currentSheet.sheetWarnings.map((w, i) => <li key={i}>{w}</li>)}
      </ul>}

      <div className="inspect-grid">
        <label className="field">
          <span>Mẫu bảng</span>
          <select value={sheetCfg.profile ?? 'AUTO'} onChange={e => updateSheet({ profile: e.target.value })}>
            {profileOptions.map(([val, text]) => <option key={val} value={val}>{text}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Dòng tiêu đề cột (Header)</span>
          <input type="number" min={1} max={100} value={sheetCfg.headerRowIndex ?? currentSheet.headerRowIndex}
            onChange={e => {
              const n = Number(e.target.value);
              if (Number.isFinite(n) && n >= 1) updateSheet({ headerRowIndex: n });
            }} />
        </label>
        {mappingTargets.map(([key, label]) => {
          const val = sheetCfg.columnMap?.[key] ?? currentSheet.mapping?.[key];
          return <label className="field" key={key}>
            <span>{label}</span>
            <select value={val == null || val < 0 ? '' : String(val)} onChange={e => updateColMapping(key, e.target.value)}>
              <option value="">— Không dùng —</option>
              {(currentSheet.columns ?? []).map(col => (
                <option key={col.colIndex} value={String(col.colIndex)}>
                  {col.colLetter}: {col.label || '(trống)'}
                </option>
              ))}
            </select>
          </label>;
        })}
      </div>

      {currentSheet.previewRows?.length > 0 && <div className="table-scroll" tabIndex={0} role="region" aria-label="Xem trước dữ liệu trích xuất">
        <table>
          <thead>
            <tr>
              <th>Dòng</th>
              <th>Họ và tên</th>
              <th>Thửa / Tờ</th>
              <th>DT thu hồi (m²)</th>
              <th>Loại đất</th>
              <th>Địa chỉ / Thôn</th>
              <th>Cảnh báo</th>
            </tr>
          </thead>
          <tbody>
            {currentSheet.previewRows.map(pr => {
              const hasStrict = (pr.warnings ?? []).some(w => STRICT_ERROR_CODES.has(w));
              return <tr key={pr.rowNumber} className={hasStrict ? 'row-incomplete' : undefined}>
                <td>{pr.rowNumber}</td>
                <td>{pr.values?.fullName || '—'}</td>
                <td>{formatParcelAndSheet(pr.values) || '—'}</td>
                <td>{pr.values?.areaM2 || '—'}</td>
                <td>{pr.values?.landUse || '—'}</td>
                <td>{pr.values?.address || pr.values?.locality || '—'}</td>
                <td>
                  <WarningBadges codes={pr.warnings} />
                  {pr.values?._issueDetails && <small className="row-issue-detail">{pr.values._issueDetails}</small>}
                </td>
              </tr>;
            })}
          </tbody>
        </table>
      </div>}
    </div>
  </div>;
}

export default function Imports({ projectId, project, user }) {
  const [id, setId] = useState(null);
  const [revision, reload] = useReducer(value => value + 1, 0);
  const [selectedFile, setSelectedFile] = useState(null);
  const [options, setOptions] = useState(defaultOptions);
  const [inspection, setInspection] = useState(null);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectError, setInspectError] = useState(null);
  const [presetNotice, setPresetNotice] = useState(null);
  const uploadAttempt = useRef(null);
  const inspectSeq = useRef(0);
  const path = '/projects/' + projectId + '/imports';

  async function runInspect(file, nextOptions, applyPresets = false) {
    if (!file) return;
    const seq = ++inspectSeq.current;
    setInspectBusy(true);
    setInspectError(null);
    try {
      const form = new FormData();
      form.set('file', file);
      if (nextOptions) form.set('options', JSON.stringify(nextOptions));
      const result = await api(path + '/inspect', { method: 'POST', body: form });
      if (seq !== inspectSeq.current) return;

      if (applyPresets && result?.sheets?.length) {
        const matchedSheets = [];
        let mergedGlobal = { ...nextOptions };
        let appliedAny = false;
        for (const sh of result.sheets) {
          const preset = loadPreset(sheetSignature(sh));
          if (preset) {
            appliedAny = true;
            matchedSheets.push({
              sheetIndex: sh.sheetIndex,
              sheetName: sh.sheetName,
              selected: sh.recommendedSelected,
              profile: preset.profile ?? 'AUTO',
              headerRowIndex: preset.headerRowIndex ?? sh.headerRowIndex,
              decodeTcvn3: preset.decodeTcvn3 ?? sh.tcvn3Detected,
              columnMap: preset.columnMap ?? sh.mapping,
            });
            mergedGlobal = {
              ...mergedGlobal,
              inheritParentChild: preset.inheritParentChild ?? mergedGlobal.inheritParentChild,
              splitCoOwnersPlus: preset.splitCoOwnersPlus ?? mergedGlobal.splitCoOwnersPlus,
              publicLandPolicy: preset.publicLandPolicy ?? mergedGlobal.publicLandPolicy,
              groupMultiParcelOwners: preset.groupMultiParcelOwners ?? mergedGlobal.groupMultiParcelOwners,
            };
          }
        }
        if (appliedAny) {
          const withPreset = { ...mergedGlobal, sheets: matchedSheets };
          setOptions(withPreset);
          setPresetNotice('Đã tự động áp dụng mẫu ánh xạ cột đã lưu cho bảng dữ liệu này.');
          await runInspect(file, withPreset, false);
          return;
        }
      }
      setInspection(result);
    } catch (err) {
      if (seq === inspectSeq.current) {
        setInspectError(err.message);
        setInspection(null);
      }
    } finally {
      if (seq === inspectSeq.current) setInspectBusy(false);
    }
  }

  function handleFileChange(event) {
    const file = event.target.files?.[0] ?? null;
    const fresh = defaultOptions();
    setSelectedFile(file);
    setOptions(fresh);
    setInspection(null);
    setInspectError(null);
    setPresetNotice(null);
    if (file) {
      runInspect(file, fresh, true);
    }
  }

  function handleOptionsChange(nextOptions) {
    setOptions(nextOptions);
    setPresetNotice(null);
    if (selectedFile) {
      runInspect(selectedFile, nextOptions, false);
    }
  }

  function handleSavePreset(sheet, sheetCfg) {
    savePreset(sheetSignature(sheet), sheetCfg, options);
    setPresetNotice(`Đã lưu mẫu ánh xạ cho bảng "${sheet.sheetName}". Lần sau tải file cùng cấu trúc sẽ tự động áp dụng.`);
  }

  return <div className="page-stack">
    <Box title="Nhập tài liệu Word và Excel" icon="upload">
      <ActionForm reset className="upload-area" label="Tải lên và trích xuất" icon="upload" run={async values => {
        const body = new FormData();
        body.set('file', values.file);
        const optionsJson = inspection ? JSON.stringify(options) : '';
        if (optionsJson) body.set('options', optionsJson);
        if (uploadAttempt.current?.file !== values.file
          || uploadAttempt.current?.projectId !== projectId
          || uploadAttempt.current?.optionsJson !== optionsJson) {
          uploadAttempt.current = { file: values.file, projectId, optionsJson, key: crypto.randomUUID() };
        }
        const batch = await api(path, { method: 'POST', body, headers: { 'Idempotency-Key': uploadAttempt.current.key } });
        uploadAttempt.current = null;
        setSelectedFile(null);
        setInspection(null);
        setPresetNotice(null);
        setId(batch.batchId); reload(); return 'Đã nhận tệp. Lô đang được xử lý.';
      }}>
        <Field label="Tệp Word hoặc Excel" name="file" type="file" accept=".docx,.xlsx,.xls,.csv" required
          onChange={handleFileChange}
          hint="Hỗ trợ XLSX, XLS, DOCX, CSV (kể cả font TCVN3, header nhiều tầng và thửa đồng sử dụng). Tối đa 8 MB." />
        {inspectError && <Feedback>{inspectError}</Feedback>}
        {inspectBusy && !inspection && <Loading>Đang phân tích cấu trúc tệp và kiểm tra font chữ…</Loading>}
        {inspection && <InspectWizard
          key={selectedFile ? `${selectedFile.name}:${selectedFile.size}:${selectedFile.lastModified}` : inspection.fileName}
          inspection={inspection} options={options} busy={inspectBusy}
          presetNotice={presetNotice} onChangeOptions={handleOptionsChange} onSavePreset={handleSavePreset} />}
      </ActionForm>
    </Box>
    {id && <Batch key={id} id={id} project={project} user={user} onChanged={reload} />}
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
