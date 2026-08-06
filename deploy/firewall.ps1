# 添加防火墙入站规则（需管理员）
$ruleName = "Miqi Learning 3000"
$existing = Get-NetFirewallRule -DisplayName $ruleName -ErrorAction SilentlyContinue
if ($existing) {
    Write-Host "规则已存在，跳过"
} else {
    New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Any | Out-Null
    Write-Host "防火墙规则已添加: $ruleName"
}
$check = Get-NetFirewallRule -DisplayName $ruleName
Write-Host ("验证: " + $check.DisplayName + " | Enabled=" + $check.Enabled + " | Action=" + ($check | Get-NetFirewallAddressFilter).Protocol)
Start-Sleep 1
