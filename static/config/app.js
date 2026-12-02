import { invokeRemote } from '@forge/bridge';

const connectionStatus = document.getElementById('connection-status');
const codeInput = document.getElementById('pairing-code');
const connectButton = document.getElementById('connect');
const status = document.getElementById('status');
const disconnectButton = document.getElementById('disconnect');
const disconnectStatus = document.getElementById('disconnect-status');

function setStatus(target, message, state = 'info') {
  target.textContent = message;
  target.dataset.state = state;
}

async function loadConnectionStatus() {
  try {
    const response = await invokeRemote({
      path: '/api/v1/jira/context',
      method: 'GET'
    });
    if (response.body?.linked === true) {
      setStatus(connectionStatus, `Connected to ${response.body.company_name || 'a Seepsight workspace'} for this Jira account.`, 'success');
    } else {
      setStatus(connectionStatus, 'This Jira account is not linked to a Seepsight workspace yet.');
    }
  } catch {
    setStatus(connectionStatus, 'The Seepsight service is not reachable yet. Complete the backend deployment before pairing.');
  }
}

void loadConnectionStatus();

connectButton.addEventListener('click', async () => {
  const code = codeInput.value.trim();
  if (!/^[A-Za-z0-9_-]{24,128}$/.test(code)) {
    setStatus(status, 'Enter the complete one-time pairing code from Seepsight.', 'error');
    codeInput.focus();
    return;
  }
  connectButton.disabled = true;
  connectButton.textContent = 'Connecting…';
  setStatus(status, 'Verifying this Jira account and pairing code…');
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
    setStatus(status, `Connected to ${response.body.company_name || 'your Seepsight workspace'}. You can now use the Seepsight Procurement agent in Jira.`, 'success');
    await loadConnectionStatus();
  } catch (error) {
    setStatus(status, error instanceof Error ? error.message : 'Connection failed. Please try again.', 'error');
  } finally {
    connectButton.disabled = false;
    connectButton.textContent = 'Connect workspace';
  }
});

let disconnectArmed = false;
disconnectButton.addEventListener('click', async () => {
  if (!disconnectArmed) {
    disconnectArmed = true;
    disconnectButton.textContent = 'Confirm disconnect';
    setStatus(disconnectStatus, 'Select Confirm disconnect again to revoke this Jira account link.');
    return;
  }
  disconnectButton.disabled = true;
  disconnectButton.textContent = 'Disconnecting…';
  setStatus(disconnectStatus, 'Revoking this Jira account link…');
  try {
    const response = await invokeRemote({
      path: '/api/v1/jira/unlink',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: {}
    });
    if (response.status < 200 || response.status >= 300) {
      throw new Error(response.body?.error || 'The Jira account could not be disconnected.');
    }
    disconnectArmed = false;
    disconnectButton.textContent = 'Disconnect this Jira account';
    setStatus(
      disconnectStatus,
      response.body?.revoked ? 'This Jira account is now disconnected from Seepsight.' : 'This Jira account has no active Seepsight link.',
      'success'
    );
    await loadConnectionStatus();
  } catch (error) {
    disconnectArmed = false;
    disconnectButton.textContent = 'Disconnect this Jira account';
    setStatus(disconnectStatus, error instanceof Error ? error.message : 'Disconnection failed. Please try again.', 'error');
  } finally {
    disconnectButton.disabled = false;
  }
});
