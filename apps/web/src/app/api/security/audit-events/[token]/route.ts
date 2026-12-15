// kube-apiserver cannot send a bearer token over plain HTTP, so its audit webhook carries the token as this path segment.
export { POST } from '../route'
