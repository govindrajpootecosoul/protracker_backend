const nodemailer = require('nodemailer');

// Microsoft Graph Mail (Client Credentials) helpers
async function getGraphAccessToken() {
  const tenantId = process.env.TENANT_ID;
  const clientId = process.env.CLIENT_ID;
  const clientSecret = process.env.CLIENT_SECRET;

  if (!tenantId || !clientId || !clientSecret) {
    console.error('❌ Graph API credentials missing: TENANT_ID, CLIENT_ID, or CLIENT_SECRET not found');
    return null;
  }

  const url = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
  const params = new URLSearchParams();
  params.append('client_id', clientId);
  params.append('client_secret', clientSecret);
  params.append('grant_type', 'client_credentials');
  params.append('scope', 'https://graph.microsoft.com/.default');

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params,
    });

    if (!resp.ok) {
      const errorText = await resp.text();
      console.error(`❌ Graph API token request failed: ${resp.status} - ${errorText}`);
      return null;
    }
    const data = await resp.json();
    if (data.access_token) {
      console.log('✅ Graph API access token obtained successfully');
      return data.access_token;
    }
    console.error('❌ Graph API token response missing access_token');
    return null;
  } catch (error) {
    console.error('❌ Graph API token request error:', error.message);
    return null;
  }
}

async function sendViaGraph({ to, cc, subject, html, text, from }) {
  const organizer = process.env.ORGANIZER_EMAIL;
  if (!organizer) {
    console.error('❌ ORGANIZER_EMAIL not configured');
    return { accepted: [], rejected: [to], messageId: null, previewURL: null };
  }

  const token = await getGraphAccessToken();
  if (!token) {
    console.error('❌ Failed to get Graph API access token');
    return { accepted: [], rejected: [to], messageId: null, previewURL: null };
  }

  const endpoint = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(organizer)}/sendMail`;
  const message = {
    message: {
      subject: subject || '',
      body: {
        contentType: html ? 'HTML' : 'Text',
        content: html || text || '',
      },
      from: from ? { emailAddress: { address: from } } : undefined,
      toRecipients: Array.isArray(to)
        ? to.map((addr) => ({ emailAddress: { address: addr } }))
        : [{ emailAddress: { address: to } }],
      ccRecipients: cc && Array.isArray(cc) && cc.length > 0
        ? cc.map((addr) => ({ emailAddress: { address: addr } }))
        : (cc ? [{ emailAddress: { address: cc } }] : []),
    },
    saveToSentItems: false,
  };

  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(message),
  });

  if (!resp.ok) {
    const errorText = await resp.text();
    // eslint-disable-next-line no-console
    console.error('❌ Graph sendMail failed:', resp.status, errorText);
    return { accepted: [], rejected: Array.isArray(to) ? to : [to], messageId: null, previewURL: null };
  }

  const toArray = Array.isArray(to) ? to : [to];
  console.log(`✅ Graph API email sent successfully to: ${toArray.join(', ')}`);
  return { accepted: toArray, rejected: [], messageId: null, previewURL: null };
}

function buildTransport() {
  const host = process.env.EMAIL_HOST;
  const port = Number(process.env.EMAIL_PORT || 587);
  const secure = String(process.env.EMAIL_SECURE || 'false') === 'true';
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASS;

  if (!host || !user || !pass) {
    // eslint-disable-next-line no-console
    console.warn('Email transport not fully configured. Skipping transporter initialization.');
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });
}

const transporter = buildTransport();

async function sendEmail({ to, cc, subject, html, text, from }) {
  // Prefer Microsoft Graph if credentials provided
  const tenantId = process.env.TENANT_ID;
  const clientId = process.env.CLIENT_ID;
  const clientSecret = process.env.CLIENT_SECRET;
  const organizerEmail = process.env.ORGANIZER_EMAIL;
  
  const hasGraphCredentials = tenantId && clientId && clientSecret && organizerEmail;
  
  if (hasGraphCredentials) {
    console.log('📧 Using Microsoft Graph API for email sending');
    console.log(`   TENANT_ID: ${tenantId ? '✅ Set' : '❌ Missing'}`);
    console.log(`   CLIENT_ID: ${clientId ? '✅ Set' : '❌ Missing'}`);
    console.log(`   CLIENT_SECRET: ${clientSecret ? '✅ Set' : '❌ Missing'}`);
    console.log(`   ORGANIZER_EMAIL: ${organizerEmail || '❌ Missing'}`);
    try {
      const result = await sendViaGraph({ to, cc, subject, html, text, from });
      if (result.accepted && result.accepted.length > 0) {
        console.log('✅ Email sent successfully via Graph API');
        return result;
      }
      console.warn('⚠️ Graph API returned no accepted recipients');
      // Continue to fallback if Graph API failed
    } catch (e) {
      // eslint-disable-next-line no-console
      console.error('❌ Graph email failed:', e.message);
      console.error('   Stack:', e.stack);
      // Fall through to SMTP
    }
  } else {
    console.log('⚠️ Microsoft Graph API credentials not found:');
    console.log(`   TENANT_ID: ${tenantId ? '✅ Set' : '❌ Missing'}`);
    console.log(`   CLIENT_ID: ${clientId ? '✅ Set' : '❌ Missing'}`);
    console.log(`   CLIENT_SECRET: ${clientSecret ? '✅ Set' : '❌ Missing'}`);
    console.log(`   ORGANIZER_EMAIL: ${organizerEmail || '❌ Missing'}`);
    console.log('   Checking SMTP...');
  }

  // Fallback to SMTP transporter if configured
  if (transporter) {
    console.log('📧 Using SMTP for email sending');
    const mailFrom = from || process.env.EMAIL_FROM || process.env.EMAIL_USER;
    try {
      const mailOptions = { from: mailFrom, to, subject, html, text };
      if (cc) {
        mailOptions.cc = Array.isArray(cc) ? cc : [cc];
      }
      const info = await transporter.sendMail(mailOptions);
      return {
        accepted: info.accepted,
        rejected: info.rejected,
        messageId: info.messageId,
        previewURL: typeof nodemailer.getTestMessageUrl === 'function' ? nodemailer.getTestMessageUrl(info) : null,
      };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('SMTP email failed:', error.message);
    }
  } else {
    // eslint-disable-next-line no-console
    console.warn('⚠️ No email transport configured. Neither Graph API nor SMTP is available.');
  }

  console.error('❌ All email sending methods failed. Please check email configuration.');
  return { accepted: [], rejected: Array.isArray(to) ? to : [to], messageId: null, previewURL: null };
}

module.exports = {
  sendEmail,
};


