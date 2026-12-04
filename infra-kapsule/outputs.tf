output "cluster_id" {
  value = scaleway_k8s_cluster.lol.id
}

output "kubeconfig" {
  description = "terraform output -raw kubeconfig > kubeconfig (ignored by git)"
  value       = scaleway_k8s_cluster.lol.kubeconfig[0].config_file
  sensitive   = true
}

output "registry" {
  description = "Image prefix: REGISTRY/lol-api:TAG"
  value       = scaleway_registry_namespace.lol.endpoint
}

output "database_url" {
  description = "Goes into the Kubernetes Secret lolwatch (k8s/secret.example.yaml)"
  value = format(
    "postgres://%s:%s@%s:%d/%s",
    scaleway_rdb_instance.db.user_name,
    random_password.db.result,
    scaleway_rdb_instance.db.private_network[0].ip,
    scaleway_rdb_instance.db.private_network[0].port,
    scaleway_rdb_database.lol.name,
  )
  sensitive = true
}
