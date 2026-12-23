import { useQuery } from '@tanstack/react-query'
import { ServiceSlim } from '../../types/services'
import api from '~/lib/api'

export interface ServiceInstalledStatus {
  /** False until the services list has loaded, then whether the service is installed. */
  isInstalled: boolean
  loading: boolean
}

// Returns an object, never a boolean: destructure `isInstalled` rather than
// testing the result directly, which is always truthy.
const useServiceInstalledStatus = (serviceName: string): ServiceInstalledStatus => {
  const { data, isFetching } = useQuery<ServiceSlim[] | undefined>({
    queryKey: ['installed-services'],
    queryFn: () => api.getSystemServices(),
  })

  const isInstalled =
    data?.some((service) => service.service_name === serviceName && service.installed) ?? false

  return { isInstalled, loading: isFetching }
}

export default useServiceInstalledStatus
