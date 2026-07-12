/**
 * IRCEP WCMS AutoFill — Background Service Worker v2
 */

chrome.runtime.onInstalled.addListener((details) => {
  console.log('[IRCEP WCMS AutoFill] Installed:', details.reason);

  if (details.reason === 'install') {
    chrome.storage.local.set({
      wcmsMapping: {},
      settings: {
        defaultDelay: 500,
        defaultToBePaid: 100,
      },
    });
  }
});

// Badge indicator on ircep.gov.in tabs
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url) {
    const isIRCEP = tab.url.includes('ircep.gov.in');

    if (isIRCEP) {
      chrome.action.setBadgeText({ tabId, text: 'ON' });
      chrome.action.setBadgeBackgroundColor({ tabId, color: '#22c55e' });
    } else {
      chrome.action.setBadgeText({ tabId, text: '' });
    }
  }
});

console.log('[IRCEP WCMS AutoFill] Background service worker started');
