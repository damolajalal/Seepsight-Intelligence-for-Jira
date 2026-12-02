import { invokeRemote } from '@forge/bridge';

const codeInput = document.getElementById('pairing-code');
const connectButton = document.getElementById('connect');
const status = document.getElementById('status');

function setStatus(message, state = 'info') {
  status.textContent = message;
  status.dataset.state = state;
}

connectButton.addEventListener('click', async () => {
  const code = codeInput.value.trim();
  if (!/^[A-Za-z0-9_-]{24,128}$/.test(code)) {
    setStatus('Enter the complete one-time pairing code from Seepsight.', 'error');
    codeInput.focus();
    return;
  }
  connectButton.disabled = true;
  connectButton.textContent = 'Connecting…';
  setStatus('Verifying this Jira account and pairing code…');
  try {
    const response = await invokeRemote({
      path: '/api/v1/jira/pair',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { code }
    });
    if (response.status < 200 || response.status >= 300 || response.body?.linked !== true) {
      const message = response.body?.error || 'The pairing code could not be accepted. Generate a new code in Seepsight and try again.';
      throw new Error(message);
    }
    codeInput.value = '';
    setStatus(`Connected to ${response.body.company_name || 'your Seepsight workspace'}. You can now use the Seepsight Procurement agent in Jira.`, 'success');
  } catch (error) {
    setStatus(error instanceof Error ? error.message : 'Connection failed. Please try again.', 'error');
  } finally {
    connectButton.disabled = false;
    connectButton.textContent = 'Connect workspace';
  }
});
