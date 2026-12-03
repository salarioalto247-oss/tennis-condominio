export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Metodo non consentito' });
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: 'Variabili d ambiente Supabase non configurate' });
  }

  const headers = {
    'apikey': supabaseKey,
    'Authorization': `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json'
  };

  try {
    const {
      cognomi,
      pin = '1234',
      attivo = true,
      quota_pagata = false,
      anno_quota = null,
      skipExisting = true
    } = req.body || {};

    if (!Array.isArray(cognomi) || cognomi.length === 0) {
      return res.status(400).json({ error: 'Nessun cognome valido ricevuto.' });
    }

    const cleanedList = cognomi
      .map((c) => (typeof c === 'string' ? c.trim() : ''))
      .filter((c) => c.length > 0);

    if (cleanedList.length === 0) {
      return res.status(400).json({ error: 'L\'elenco dei cognomi è vuoto dopo la pulizia.' });
    }

    let toInsert = cleanedList;
    let skipped = [];

    if (skipExisting) {
      const existingRes = await fetch(`${supabaseUrl}/rest/v1/utenti?select=cognome`, {
        headers: {
          'apikey': supabaseKey,
          'Authorization': `Bearer ${supabaseKey}`
        }
      });

      const existingData = await existingRes.json();
      if (!existingRes.ok) {
        throw new Error(JSON.stringify(existingData));
      }

      const existingSet = new Set(
        (Array.isArray(existingData) ? existingData : [])
          .map((r) => (r.cognome ? r.cognome.trim().toLowerCase() : ''))
          .filter(Boolean)
      );

      toInsert = [];
      for (const cognome of cleanedList) {
        if (existingSet.has(cognome.toLowerCase())) {
          skipped.push(cognome);
        } else {
          toInsert.push(cognome);
          existingSet.add(cognome.toLowerCase());
        }
      }
    }

    if (toInsert.length === 0) {
      return res.status(200).json({
        success: true,
        insertedCount: 0,
        skippedCount: skipped.length,
        skipped,
        message: 'Nessun nuovo utente inserito: tutti i cognomi erano già presenti.'
      });
    }

    const rowsToInsert = toInsert.map((cognome) => ({
      cognome,
      pin: String(pin || '1234'),
      is_admin: false,
      attivo: Boolean(attivo),
      quota_pagata: Boolean(quota_pagata),
      anno_quota: anno_quota ? String(anno_quota).trim() : null,
      data_pagamento: null
    }));

    const insertRes = await fetch(`${supabaseUrl}/rest/v1/utenti`, {
      method: 'POST',
      headers: {
        ...headers,
        'Prefer': 'return=representation'
      },
      body: JSON.stringify(rowsToInsert)
    });

    const insertedData = await insertRes.json();
    if (!insertRes.ok) {
      throw new Error(JSON.stringify(insertedData));
    }

    try {
      const clientIp = req.headers['x-forwarded-for']
        ? req.headers['x-forwarded-for'].split(',')[0].trim()
        : 'N.D.';

      await fetch(`${supabaseUrl}/rest/v1/activity_logs`, {
        method: 'POST',
        headers: {
          ...headers,
          'Prefer': 'return=minimal'
        },
        body: JSON.stringify({
          user_email: 'Amministratore',
          action: 'IMPORT_USERS',
          ip_address: clientIp,
          metadata: {
            inserted_count: Array.isArray(insertedData) ? insertedData.length : rowsToInsert.length,
            skipped_count: skipped.length,
            ip_dispositivo: clientIp
          }
        })
      });
    } catch (logErr) {
      console.error('Errore scrittura log importazione:', logErr);
    }

    const count = Array.isArray(insertedData) ? insertedData.length : rowsToInsert.length;

    return res.status(200).json({
      success: true,
      insertedCount: count,
      skippedCount: skipped.length,
      inserted: Array.isArray(insertedData) ? insertedData : [],
      skipped,
      message: `Importazione completata: ${count} utenti inseriti.`
    });
  } catch (err) {
    console.error('Errore importazione utenti:', err);
    return res.status(500).json({ error: err.message || 'Errore interno' });
  }
}