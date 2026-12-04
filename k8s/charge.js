// k6 load test for the HPA: $env:URL = "http://NODE_IP:30080/api/load"; k6 run k8s/charge.js
import http from 'k6/http';

export const options = {
  stages: [
    { duration: '1m', target: 5 },
    { duration: '3m', target: 20 },
    { duration: '30s', target: 0 },
  ],
};

export default function () {
  http.get(__ENV.URL);
}
