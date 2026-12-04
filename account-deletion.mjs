const url = new URL(window.location.href);
if (url.searchParams.get('deleted') === '1') {
  const result = document.getElementById('deletion-result');
  result.textContent = url.searchParams.get('local') === 'failed'
    ? '공통 계정 삭제를 마쳤습니다. 이 기기의 일부 저장공간은 정리하지 못했습니다. 기기 설정에서 SCYL 데이터를 삭제해 주세요.'
    : '공통 계정과 이 기기의 SCYL 데이터를 삭제했습니다.';
  result.hidden = false;
  document.getElementById('deletion-start').hidden = true;
  window.history.replaceState(null, '', url.pathname);
}
