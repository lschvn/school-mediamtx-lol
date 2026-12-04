output "public_ip" {
  value = scaleway_instance_ip.public.address
}

output "web_url" {
  value = "http://${scaleway_instance_ip.public.address}"
}

output "api_url" {
  description = "API_URL for agent/.env and the mobile app"
  value       = "http://${scaleway_instance_ip.public.address}:3000"
}

output "mediamtx_base_url" {
  value = "http://${scaleway_instance_ip.public.address}:8889"
}

output "ssh" {
  value = "ssh -i ~/.ssh/lolwatch_ed25519 ubuntu@${scaleway_instance_ip.public.address}"
}
