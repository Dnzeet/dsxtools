
const CURRENT_VERSION = 'v1.0.1';

async function checkForAppUpdates() {
  const btn = document.getElementById('checkUpdateBtn');
  const icon = document.getElementById('updateSpinnerIcon');
  const btnText = document.getElementById('updateBtnText');
  const notice = document.getElementById('updateNotice');
  
  if (!btn || !notice) return;

  if (icon) icon.classList.add('fa-spin');
  if (btnText) btnText.innerText = 'Checking...';
  notice.style.display = 'none';

  try {
    const res = await fetch('https://api.github.com/repos/Dnzeet/dsxtools/releases/latest', {
      headers: { 'Accept': 'application/vnd.github.v3+json' }
    });
    if (!res.ok) throw new Error('Network error or rate limit');
    
    const release = await res.json();
    const latestVersion = release.tag_name || '';
    
    if (latestVersion && latestVersion !== CURRENT_VERSION) {
      const apkAsset = (release.assets || []).find(a => a.name.endsWith('.apk'));
      const downloadUrl = apkAsset ? apkAsset.browser_download_url : release.html_url;
      
      notice.className = 'alert alert-success d-flex flex-column gap-2 p-2 mb-3';
      notice.innerHTML = '<div class="d-flex align-items-center gap-2"><i class="fas fa-circle-check text-success fs-5"></i><div><strong>New version available: ' + latestVersion + '</strong> (current: ' + CURRENT_VERSION + ')</div></div><a href="' + downloadUrl + '" target="_blank" class="btn btn-sm btn-success fw-bold align-self-start"><i class="fas fa-download me-1"></i>Download Update</a>';
      notice.style.display = 'block';
    } else {
      notice.className = 'alert alert-info p-2 mb-3';
      notice.innerHTML = '<i class="fas fa-info-circle me-1"></i>You are on the latest version (' + CURRENT_VERSION + ').';
      notice.style.display = 'block';
    }
  } catch (err) {
    console.error('Update check failed:', err);
    notice.className = 'alert alert-warning p-2 mb-3';
    notice.innerHTML = '<i class="fas fa-exclamation-triangle me-1"></i>Could not check updates. Check internet connection.';
    notice.style.display = 'block';
  } finally {
    if (icon) icon.classList.remove('fa-spin');
    if (btnText) btnText.innerText = 'Check for Updates';
  }
}

window.checkForAppUpdates = checkForAppUpdates;
