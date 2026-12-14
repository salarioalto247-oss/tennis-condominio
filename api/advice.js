export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return res.status(500).json({ error: 'Variabili d ambiente Supabase non configurate' });
  }

  const headers = {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json'
  };

  const chiaveAvviso = 'avviso_globale_condominio';

  try {
    if (req.method === 'GET') {
      const response = await fetch(
        `${supabaseUrl}/rest/v1/impostazioni?chiave=eq.${encodeURIComponent(chiaveAvviso)}&select=valore`,
        {
          headers: {
            apikey: supabaseKey,
            Authorization: `Bearer ${supabaseKey}`
          }
        }
      );

      const rows = await response.json();
      if (!response.ok) {
        throw new Error(JSON.stringify(rows));
      }

      if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(200).json({ attivo: false, testo: '' });
      }

      const raw = rows[0].valore;
      const parsed = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {});

      return res.status(200).json({
        attivo: Boolean(parsed.attivo),
        testo: typeof parsed.testo === 'string' ? parsed.testo : ''
      });
    }

    if (req.method === 'POST') {
      const body = req.body || {};
      const attivo = Boolean(body.attivo);
      const testo = typeof body.testo === 'string' ? body.testo.trim() : '';
      const payloadValore = { attivo, testo };

      const upsertRes = await fetch(
        `${supabaseUrl}/rest/v1/impostazioni?on_conflict=chiave`,
        {
          method: 'POST',
          headers: {
            ...headers,
            Prefer: 'resolution=merge-duplicates,return=representation'
          },
          body: JSON.stringify([
            {
              chiave: chiaveAvviso,
              valore: payloadValore
            }
          ])
        }
      );

      const saved = await upsertRes.json();
      if (!upsertRes.ok) {
        throw new Error(JSON.stringify(saved));
      }

      try {
        const clientIp = req.headers['x-forwarded-for']
          ? req.headers['x-forwarded-for'].split(',')[0].trim()
          : 'N.D.';

        await fetch(`${supabaseUrl}/rest/v1/activity_logs`, {
          method: 'POST',
          headers: {
            ...headers,
            Prefer: 'return=minimal'
          },
          body: JSON.stringify({
            user_email: 'Amministratore',
            action: 'UPDATE_ADVICE',
            ip_address: clientIp,
            metadata: {
              attivo,
              has_testo: testo.length > 0,
              ip_dispositivo: clientIp
            }
          })
        });
      } catch (logErr) {
        console.error('Errore scrittura log advice:', logErr);
      }

      return res.status(200).json({
        success: true,
        attivo,
        testo,
        data: saved
      });
    }

    return res.status(405).json({ error: 'Metodo non consentito' });
  } catch (err) {
    console.error('Errore /api/advice:', err);
    return res.status(500).json({ error: err.message || 'Errore interno' });
  }
}