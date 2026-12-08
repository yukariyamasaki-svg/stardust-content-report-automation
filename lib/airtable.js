const { getAirtablePat } = require('./keychain');
const config = require('../config');

const AIRTABLE_API_BASE = 'https://api.airtable.com/v0';
const AIRTABLE_CONTENT_API_BASE = 'https://content.airtable.com/v0';

function authHeaders() {
  return {
    Authorization: `Bearer ${getAirtablePat()}`,
    'Content-Type': 'application/json',
  };
}

const NUMERIC_FIELD_TYPES = new Set(['number', 'currency', 'percent', 'rating', 'duration']);
const schemaCache = new Map();

// Airtable の実スキーマ（フィールド名→型）を取得する。CSVの値は全て文字列で来るが、
// number系フィールドに文字列を送ると 422 INVALID_VALUE_FOR_COLUMN になるため、
// 送信前にスキーマを見て実際の型に変換する。
async function getFieldTypes(tableId) {
  if (schemaCache.has(tableId)) return schemaCache.get(tableId);

  const res = await fetch(`${AIRTABLE_API_BASE}/meta/bases/${config.AIRTABLE_BASE_ID}/tables`, {
    headers: authHeaders(),
  });
  if (!res.ok) {
    throw new Error(`Airtable スキーマ取得エラー: ${res.status} - ${(await res.text()).slice(0, 300)}`);
  }
  const data = await res.json();
  for (const table of data.tables) {
    const types = {};
    for (const field of table.fields) {
      types[field.name] = field.type;
    }
    schemaCache.set(table.id, types);
  }

  return schemaCache.get(tableId) || {};
}

async function coerceFieldsForTable(tableId, fields) {
  const fieldTypes = await getFieldTypes(tableId);
  const coerced = {};
  for (const [key, value] of Object.entries(fields)) {
    if (NUMERIC_FIELD_TYPES.has(fieldTypes[key]) && typeof value === 'string' && value !== '') {
      const parsed = Number(value);
      coerced[key] = Number.isNaN(parsed) ? value : parsed;
    } else {
      coerced[key] = value;
    }
  }
  return coerced;
}

async function fetchAll(tableId, options = {}) {
  const records = [];
  let offset;

  do {
    const url = new URL(`${AIRTABLE_API_BASE}/${config.AIRTABLE_BASE_ID}/${tableId}`);
    (options.fields || []).forEach((f) => url.searchParams.append('fields[]', f));
    if (options.filterByFormula) url.searchParams.set('filterByFormula', options.filterByFormula);
    if (options.view) url.searchParams.set('view', options.view);
    if (offset) url.searchParams.set('offset', offset);

    const res = await fetch(url, { headers: authHeaders() });
    if (!res.ok) {
      throw new Error(`Airtable GET エラー: ${res.status} - ${(await res.text()).slice(0, 300)}`);
    }
    const data = await res.json();
    records.push(...data.records);
    offset = data.offset;
  } while (offset);

  return records;
}

async function batchWrite(tableId, records, method) {
  let processed = 0;

  for (let i = 0; i < records.length; i += 10) {
    const batch = records.slice(i, i + 10);
    const res = await fetch(`${AIRTABLE_API_BASE}/${config.AIRTABLE_BASE_ID}/${tableId}`, {
      method,
      headers: authHeaders(),
      body: JSON.stringify({ records: batch }),
    });
    if (!res.ok) {
      throw new Error(`Airtable ${method} エラー (batch ${i}): ${res.status} - ${(await res.text()).slice(0, 300)}`);
    }
    processed += batch.length;

    if (i + 10 < records.length) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  return processed;
}

function createRecords(tableId, records) {
  return batchWrite(tableId, records, 'POST');
}

async function createRecordsReturningIds(tableId, records) {
  const ids = [];

  for (let i = 0; i < records.length; i += 10) {
    const batch = records.slice(i, i + 10);
    const res = await fetch(`${AIRTABLE_API_BASE}/${config.AIRTABLE_BASE_ID}/${tableId}`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ records: batch }),
    });
    if (!res.ok) {
      throw new Error(`Airtable CREATE エラー (batch ${i}): ${res.status} - ${(await res.text()).slice(0, 300)}`);
    }
    const data = await res.json();
    ids.push(...data.records.map((r) => r.id));

    if (i + 10 < records.length) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  return ids;
}

async function deleteRecords(tableId, recordIds) {
  let deleted = 0;

  for (let i = 0; i < recordIds.length; i += 10) {
    const batch = recordIds.slice(i, i + 10);
    const url = new URL(`${AIRTABLE_API_BASE}/${config.AIRTABLE_BASE_ID}/${tableId}`);
    batch.forEach((id) => url.searchParams.append('records[]', id));

    const res = await fetch(url, { method: 'DELETE', headers: authHeaders() });
    if (!res.ok) {
      throw new Error(`Airtable DELETE エラー (batch ${i}): ${res.status} - ${(await res.text()).slice(0, 300)}`);
    }
    deleted += batch.length;
  }

  return deleted;
}

async function upsertRecords(tableId, records, fieldsToMergeOn) {
  let created = 0;
  let updated = 0;

  for (let i = 0; i < records.length; i += 10) {
    const batch = records.slice(i, i + 10);
    const res = await fetch(`${AIRTABLE_API_BASE}/${config.AIRTABLE_BASE_ID}/${tableId}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ performUpsert: { fieldsToMergeOn }, records: batch }),
    });
    if (!res.ok) {
      throw new Error(`Airtable UPSERT エラー (batch ${i}): ${res.status} - ${(await res.text()).slice(0, 300)}`);
    }
    const result = await res.json();
    created += (result.createdRecords || []).length;
    updated += (result.updatedRecords || []).length;

    if (i + 10 < records.length) {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  return { created, updated };
}

async function uploadAttachment(recordId, fieldName, fileBuffer, filename, contentType) {
  const res = await fetch(
    `${AIRTABLE_CONTENT_API_BASE}/${config.AIRTABLE_BASE_ID}/${recordId}/${fieldName}/uploadAttachment`,
    {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ contentType, file: fileBuffer.toString('base64'), filename }),
    }
  );
  if (!res.ok) {
    throw new Error(`Airtable uploadAttachment エラー (${recordId}/${fieldName}): ${res.status} - ${(await res.text()).slice(0, 300)}`);
  }
  return res.json();
}

module.exports = {
  fetchAll,
  createRecords,
  createRecordsReturningIds,
  deleteRecords,
  upsertRecords,
  coerceFieldsForTable,
  uploadAttachment,
};
